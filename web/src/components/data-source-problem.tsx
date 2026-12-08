import { Card, CardContent, CardHeader } from "@/components/ui/card";

/**
 * Shown by a server page in place of its content when the data layer raised a
 * `DataSourceError`. The page renders this itself, rather than leaving it to
 * `src/app/error.tsx`, because a production server (`next start`) hides the
 * message of an error that reaches the error page.
 */
export function DataSourceProblem({ message }: { message: string }) {
  return (
    <Card role="alert" className="max-w-3xl">
      <CardHeader>
        <h1 className="text-2xl font-extrabold tracking-tight">
          The viewer could not load its data
        </h1>
      </CardHeader>
      <CardContent>
        <p className="text-base whitespace-pre-line">
          {message.trim() ||
            "The data source did not say why. Check the CAFE_DATA_SOURCE setting in .env.local."}
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          Fix the setting, restart the viewer, then reload this page.
        </p>
      </CardContent>
    </Card>
  );
}
