// A match rule as shown on screen (task 195): its plain-words label from
// `ruleLabel` in normal body text, then the raw rule name small, muted and in
// mono in parentheses, also the label's `title`. A rule not in `RULE_WORDS`
// already names itself in the fallback label ("Other match rule (<name>)"),
// so the raw name is not repeated. Used by the unmatched mentions on
// `/conflicts`, the mention match info and the Conflicts panel's review rows
// on `/admin/cafes/<id>`.
// Long labels and raw names wrap anywhere so they fit a phone-width screen.
// Pure; safe in server and client code.
import { RULE_WORDS, ruleLabel } from "./wording";

export function RuleName({ rule }: { rule: string }) {
  const label = ruleLabel(rule);
  if (!Object.prototype.hasOwnProperty.call(RULE_WORDS, rule)) {
    return <span className="min-w-0 wrap-anywhere">{label}</span>;
  }
  return (
    <span className="min-w-0 wrap-anywhere">
      <span title={rule}>{label}</span>{" "}
      <span className="font-mono text-xs text-muted-foreground">({rule})</span>
    </span>
  );
}
