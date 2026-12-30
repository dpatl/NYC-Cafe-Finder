"""Table lineage of the places steps: what each step reads and writes, and no cycles.

``STEP_IO`` is the declared (target) design. ``table_calls`` finds what a step's code
does, without running it, so ``tests/test_places_lineage.py`` can hold the two equal.
``find_cycles`` checks a set of ``(from, to)`` edges. ``python -m pipeline.lineage``
prints the declared edges, one ``reads <table> <step>`` or ``writes <step> <table>``.
"""

from __future__ import annotations

import ast
from collections.abc import Iterable, Iterator, Mapping
from pathlib import Path

_LANDED = ("dohmh_places", "overture_places", "osm_places")
_STATE = ("cafe_identity", "match_decisions", "cafe_overrides", "cafe_match_holds")
_SHADOW = (
    "places_build_cafes",
    "places_build_sources",
    "places_build_field_sources",
    "places_build_reviews",
)
_LIVE = ("cafes", "cafe_sources", "cafe_field_sources", "cafe_match_reviews")

# step -> (tables read, tables written)
STEP_IO: dict[str, tuple[frozenset[str], frozenset[str]]] = {
    step: (frozenset(reads), frozenset(writes))
    for step, reads, writes in (
        ("dohmh_land", ("_cafes_raw",), ("dohmh_places", "harvest_requests")),
        ("overture_refresh", (), ("overture_places", "harvest_requests")),
        ("osm_refresh", (), ("osm_places", "harvest_requests")),
        ("places_build", _LANDED + _STATE, _SHADOW),
        ("places_publish", _SHADOW, _LIVE),
    )
}

_ROOT = Path(__file__).resolve().parent.parent
_FOLLOWED = ("pipeline.places", "pipeline.steps._")
_WRITE_VERBS = frozenset({"insert", "upsert", "update", "delete"})
# SQL functions whose tables are known: rpc name -> (tables read, tables written). Any other
# rpc counts as a write of its own name.
_RPC_IO = {"places_publish": (_SHADOW, _LIVE)}

Edge = tuple[str, str]
Use = tuple[bool, str]  # (is a write, table or rpc name, or parameter name)


class _Uses:
    """``found`` names are literal; ``params`` are names a caller passes in."""

    def __init__(self) -> None:
        self.found: set[Use] = set()
        self.params: set[Use] = set()


class _Module:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.defs: dict[str, ast.stmt] = {}
        self.other: list[ast.stmt] = []
        self.imports: dict[str, str] = {}  # local name -> dotted target
        self.memo: dict[str, _Uses] = {}
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module and not node.level:
                for a in node.names:
                    self.imports[a.asname or a.name] = f"{node.module}.{a.name}"
            elif isinstance(node, ast.Import):
                for a in node.names:
                    name = a.asname or a.name.split(".")[0]
                    self.imports[name] = a.name if a.asname else name
        for stmt in tree.body:
            if isinstance(stmt, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
                self.defs[stmt.name] = stmt
            elif isinstance(stmt, ast.Assign | ast.AnnAssign):
                targets = stmt.targets if isinstance(stmt, ast.Assign) else [stmt.target]
                for target in targets:
                    if isinstance(target, ast.Name):
                        self.defs[target.id] = stmt
            elif not isinstance(stmt, ast.Import | ast.ImportFrom):
                self.other.append(stmt)


def _dotted(node: ast.expr) -> str:
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute) and (base := _dotted(node.value)):
        return f"{base}.{node.attr}"
    return ""


class _Scan:
    def __init__(self) -> None:
        self.modules: dict[str, _Module | None] = {}

    def _module(self, dotted: str) -> _Module | None:
        """The followed module called ``dotted``, if there is one."""
        if dotted not in self.modules:
            base = _ROOT.joinpath(*dotted.split("."))
            paths = (base.with_suffix(".py"), base / "__init__.py")
            path = next((p for p in paths if p.is_file()), None)
            followed = dotted.startswith(_FOLLOWED)
            self.modules[dotted] = _Module(path) if path and followed else None
        return self.modules[dotted]

    def _target(self, module: _Module, node: ast.expr) -> tuple[_Module, str] | None:
        """The definition a name or ``module.name`` refers to, through re-exports."""
        name = _dotted(node)
        if name in module.defs:
            return module, name
        head, _, rest = name.partition(".")
        if head not in module.imports:
            return None
        dotted = module.imports[head] + (f".{rest}" if rest else "")
        owner, _, symbol = dotted.rpartition(".")
        found = self._module(owner)
        if found is None:
            return None
        if symbol in found.defs:
            return found, symbol
        return self._target(found, ast.Name(symbol))

    def symbol(self, module: _Module, name: str) -> _Uses:
        """The uses of one top-level definition and everything it refers to."""
        if name not in module.memo:
            uses = module.memo[name] = _Uses()  # set first: recursion ends here
            self.statement(module, module.defs[name], uses)
        return module.memo[name]

    def statement(self, module: _Module, stmt: ast.stmt, uses: _Uses) -> None:
        params: set[str] = set()
        if isinstance(stmt, ast.FunctionDef | ast.AsyncFunctionDef):
            a = stmt.args
            params = {p.arg for p in (*a.posonlyargs, *a.args, *a.kwonlyargs)}
        verbs: dict[ast.expr, str] = {
            n.value: n.attr for n in ast.walk(stmt) if isinstance(n, ast.Attribute)
        }
        for node in ast.walk(stmt):
            if isinstance(node, ast.Name | ast.Attribute):
                if target := self._target(module, node):
                    uses.found |= self.symbol(*target).found
                continue
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            if isinstance(func, ast.Attribute) and func.attr in ("table", "rpc") and node.args:
                verb = "rpc" if func.attr == "rpc" else verbs.get(node, "")
                if verb not in {"select", "rpc", *_WRITE_VERBS}:
                    raise ValueError(f"{module.path}:{node.lineno}: no verb after .table(...)")
                self._name(module, node.args[0], verb != "select", params, uses)
            elif target := self._target(module, func):
                for is_write, param in self.symbol(*target).params:
                    if arg := _argument(node, target[0].defs[target[1]], param):
                        self._name(module, arg, is_write, params, uses)

    def _name(
        self, module: _Module, arg: ast.expr, is_write: bool, params: set[str], uses: _Uses
    ) -> None:
        if isinstance(arg, ast.Name) and arg.id in params:
            uses.params.add((is_write, arg.id))
            return
        if target := self._target(module, arg):
            value = getattr(target[0].defs[target[1]], "value", None)
            arg = value if isinstance(value, ast.expr) else arg
        if not (isinstance(arg, ast.Constant) and isinstance(arg.value, str)):
            raise ValueError(
                f"{module.path}:{arg.lineno}: table or rpc name is not a literal or constant"
            )
        uses.found.add((is_write, arg.value))


def _argument(call: ast.Call, definition: ast.stmt, param: str) -> ast.expr | None:
    """What ``call`` passes as ``param`` of ``definition``, or None if it is not passed."""
    for keyword in call.keywords:
        if keyword.arg == param:
            return keyword.value
    assert isinstance(definition, ast.FunctionDef | ast.AsyncFunctionDef)
    positional = [p.arg for p in (*definition.args.posonlyargs, *definition.args.args)]
    if param in positional and positional.index(param) < len(call.args):
        return call.args[positional.index(param)]
    return None


def table_calls(module_path: Path) -> tuple[set[str], set[str]]:
    """The ``(reads, writes)`` of the step module at ``module_path``, read and not run.

    Covers ``.table("<name>")`` (``select`` reads; ``insert``, ``upsert``, ``update``
    and ``delete`` write) and ``.rpc("<name>")`` (a write of its name, or the tables
    ``_RPC_IO`` lists for it), in the module and in the
    functions it uses from ``pipeline.places`` and the ``pipeline.steps._*`` helpers,
    including a name passed to a helper (``fetch_all(client, "cafes", ...)``).
    Raises ``ValueError`` only when a call it recognises has a ``.table(...)`` without
    one of those verbs chained on it, or a name argument that is neither a string
    literal, a module constant holding one, nor a parameter of the enclosing function.

    Silently missed: a helper's name parameter left to its default, calls unpacking
    ``*args`` or ``**kwargs``, a helper passed to ``functools.partial`` or a wrapper,
    relative imports, and aliased or ``from_`` calls (``t = c.table; t("cafes")``,
    ``c.from_("cafes")``).
    """
    scan = _Scan()
    module = _Module(module_path)
    uses = _Uses()
    for name in module.defs:
        uses.found |= scan.symbol(module, name).found
    for stmt in module.other:
        scan.statement(module, stmt, uses)
    reads = {name for is_write, name in uses.found if not is_write}
    writes = {name for is_write, name in uses.found if is_write}
    for rpc in writes & _RPC_IO.keys():
        writes.remove(rpc)
        reads.update(_RPC_IO[rpc][0])
        writes.update(_RPC_IO[rpc][1])
    return reads, writes


def find_cycles(edges: Iterable[Edge]) -> list[list[str]]:
    """Every cycle of the directed graph ``edges``, self-edges included.

    One entry per strongly connected group of nodes (so overlapping loops are reported
    together), as its sorted node names.
    """
    graph: dict[str, set[str]] = {}
    for start, end in edges:
        graph.setdefault(start, set()).add(end)
    reach = {node: set(_reachable(graph, node)) for node in graph}
    groups = {
        tuple(sorted(m for m in reach[node] if node in reach.get(m, ())))
        for node in graph
        if node in reach[node]
    }
    return [list(group) for group in sorted(groups)]


def _reachable(graph: Mapping[str, set[str]], start: str) -> Iterator[str]:
    """Nodes at the end of a path of one or more edges from ``start``."""
    seen: set[str] = set()
    todo = list(graph.get(start, ()))
    while todo:
        node = todo.pop()
        if node not in seen:
            seen.add(node)
            todo.extend(graph.get(node, ()))
            yield node


def edge_lines() -> list[str]:
    """The declared edges as sorted lines."""
    return sorted(
        line
        for step, (reads, writes) in STEP_IO.items()
        for line in (
            *(f"reads {table} {step}" for table in reads),
            *(f"writes {step} {table}" for table in writes),
        )
    )


if __name__ == "__main__":
    print("\n".join(edge_lines()))
