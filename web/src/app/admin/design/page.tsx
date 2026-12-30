// Task 410: the owner's samples of the design system (colour tokens, shapes and
// every primitive with its variants). Made-up text only, and no data is read.
// Nothing links here; web/README.md gives the address.

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CafeRow } from "@/components/ui/cafe-row";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { FactIcon, FactIcons } from "@/components/ui/fact-icon";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Score } from "@/components/ui/score";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SheetSample } from "./sheet-sample";

export const metadata: Metadata = { title: "Design samples" };

// Classes are written out in full: Tailwind cannot see a class built in code.
const COLOURS = [
  ["background", "bg-background text-foreground"],
  ["foreground", "bg-foreground text-background"],
  ["card", "bg-card text-card-foreground"],
  ["popover", "bg-popover text-popover-foreground"],
  ["primary", "bg-primary text-primary-foreground"],
  ["secondary", "bg-secondary text-secondary-foreground"],
  ["accent", "bg-accent text-accent-foreground"],
  ["muted", "bg-muted text-muted-foreground"],
  ["destructive", "bg-destructive text-destructive-foreground"],
  ["warning", "bg-warning text-warning-foreground"],
  ["success", "bg-success text-success-foreground"],
  ["border", "bg-border text-foreground"],
  // No text colour reads well on this one, so it is drawn as the outline it is.
  ["input", "border-4 bg-card text-card-foreground"],
  ["ring", "bg-ring text-background"],
] as const;

const SHAPES = [
  "rounded-sm",
  "rounded-md",
  "rounded-lg",
  "rounded-xl",
  "rounded-2xl",
  "rounded-3xl",
  "rounded-full",
  "rounded-xl shadow-float",
  "rounded-3xl shadow-sheet",
] as const;

const BUTTON_VARIANTS = [
  "default",
  "secondary",
  "destructive",
  "outline",
  "ghost",
  "link",
] as const;

const BADGE_VARIANTS = [
  "default",
  "secondary",
  "accent",
  "destructive",
  "warning",
  "success",
  "outline",
] as const;

const FACTS = ["wifi", "outlets", "quiet"] as const;

// A made-up picture, held in the address itself: nothing is loaded.
const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="burlywood"/><circle cx="44" cy="20" r="9" fill="gold"/><rect y="44" width="64" height="20" fill="sienna"/></svg>',
)}`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <h2 className="text-xl">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignSamplesPage() {
  return (
    // From 900px the sample sheet is a panel at the left: keep clear of it.
    <div className="flex min-w-0 flex-col gap-8 wide:pl-104">
      {/* The sample links lead here: they open nothing. */}
      <h1 id="samples-top" className="text-2xl">
        Design samples
      </h1>

      <Section title="Colours">
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {COLOURS.map(([name, classes]) => (
            <li
              key={name}
              className={`rounded-md border border-input p-4 text-sm font-semibold ${classes}`}
            >
              {name}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Corners and shadows">
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {SHAPES.map((shape) => (
            <li
              key={shape}
              className={`flex h-20 items-center justify-center bg-card p-2 text-center font-mono text-xs ${shape}`}
            >
              {shape}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Floating sheet">
        <SheetSample />
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          {BUTTON_VARIANTS.map((variant) => (
            <Button key={variant} variant={variant}>
              {variant}
            </Button>
          ))}
          <Button disabled>disabled</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm">small</Button>
          <Button size="lg">large</Button>
          <Button size="icon" aria-label="Add a sample">
            +
          </Button>
          <Button size="touch">touch</Button>
        </div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap items-center gap-2">
          {BADGE_VARIANTS.map((variant) => (
            <Badge key={variant} variant={variant}>
              {variant}
            </Badge>
          ))}
        </div>
      </Section>

      <Section title="Fields">
        <div className="grid gap-3 sm:grid-cols-3">
          <Input aria-label="Sample text" placeholder="Type something" />
          <NativeSelect aria-label="Sample browser menu" className="h-9">
            <option>First choice</option>
            <option>Second choice</option>
          </NativeSelect>
          <Select defaultValue="one">
            <SelectTrigger aria-label="Sample custom menu" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="one">First option</SelectItem>
              <SelectItem value="two">Second option</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Section>

      <Section title="Tabs">
        <Tabs defaultValue="one">
          <TabsList>
            <TabsTrigger value="one">First tab</TabsTrigger>
            <TabsTrigger value="two">Second tab</TabsTrigger>
          </TabsList>
          <TabsContent value="one">Words of the first tab.</TabsContent>
          <TabsContent value="two">Words of the second tab.</TabsContent>
        </Tabs>
      </Section>

      <Section title="Cards">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Plain card</CardTitle>
              <CardDescription>An imaginary corner table.</CardDescription>
            </CardHeader>
            <CardContent>Nothing here is real.</CardContent>
            <CardFooter>
              <Button variant="secondary" size="sm">
                Sample action
              </Button>
            </CardFooter>
          </Card>
          <Card className="border-success">
            <CardContent>A card with a success outline.</CardContent>
          </Card>
          <Card className="border-warning">
            <CardContent>A card with a warning outline.</CardContent>
          </Card>
        </div>
      </Section>

      <Section title="Chips">
        <div className="flex flex-wrap items-center gap-2">
          <Chip pressed={false}>Off</Chip>
          <Chip pressed>On</Chip>
          <Chip pressed={false} disabled>
            Disabled
          </Chip>
          <Chip pressed disabled>
            Disabled, on
          </Chip>
          <Chip asChild pressed={false}>
            <a href="#samples-top">Link, off</a>
          </Chip>
          <Chip asChild pressed>
            <a href="#samples-top">Link, on</a>
          </Chip>
          <Chip asChild pressed={false} disabled>
            <a href="#samples-top">Link, disabled</a>
          </Chip>
        </div>
      </Section>

      <Section title="Fact icons">
        {(["row", "sheet"] as const).map((size) => (
          <div key={size} className="flex items-center gap-3 text-sm">
            <span className="w-12">{size}</span>
            {FACTS.map((fact) => (
              <FactIcon key={fact} fact={fact} size={size} />
            ))}
          </div>
        ))}
        <FactIcons facts={["quiet", "wifi"]} />
      </Section>

      <Section title="Scores">
        <div className="flex flex-wrap items-center gap-3">
          <Score value={1} />
          <Score value={8} />
          <Score value={10} />
        </div>
      </Section>

      <Section title="Cafe rows">
        <ul className="flex max-w-[24.5rem] min-w-0 flex-col gap-2">
          <li>
            <CafeRow
              name="Pretend Parlour"
              href="#samples-top"
              area="Nowhere Heights"
              summary="An imaginary back room that is easy to settle into."
              facts={["wifi", "outlets", "quiet"]}
              score={9}
              thumbnail={PICTURE}
            />
          </li>
          <li>
            <CafeRow
              name="Teacup Harbour"
              href="#samples-top"
              area="Nowhere Heights"
              facts={["wifi", "outlets"]}
              thumbnail={PICTURE}
            />
          </li>
          <li>
            <CafeRow
              name="Saucer and Spoon"
              href="#samples-top"
              area="Makebelieve Hill"
              facts={["wifi", "outlets"]}
            />
          </li>
          <li>
            <CafeRow name="Name Only" href="#samples-top" />
          </li>
          <li>
            <CafeRow
              name={"Longnamewithoutanyspaces".repeat(3)}
              href="#samples-top"
              area="Makebelieve Hill"
              summary="A very long imaginary summary that goes on about tables, chairs and cups until it has to be cut."
              facts={["quiet"]}
              score={10}
              thumbnail={PICTURE}
            />
          </li>
          <li>
            <CafeRow
              name="Selected Sample"
              href="#samples-top"
              area="Nowhere Heights"
              facts={["wifi"]}
              score={7}
              selected
            />
          </li>
        </ul>
      </Section>

      <Section title="Table">
        <div className="overflow-hidden rounded-lg bg-card">
          <Table>
            <TableCaption className="mb-3">Made-up rows</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Note</TableHead>
                <TableHead className="text-right">Count</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Teaspoon</TableCell>
                <TableCell>Silver</TableCell>
                <TableCell className="text-right">3</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>Napkin</TableCell>
                <TableCell>Folded</TableCell>
                <TableCell className="text-right">12</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
      </Section>
    </div>
  );
}
