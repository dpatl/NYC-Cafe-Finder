// What a visitor's page shows in place of its content when the data layer
// raised a `DataSourceError` (task 336). A server component: the detail is
// written to the server log and, in a production build, is never sent to the
// browser.
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PLAIN_PROBLEM } from "@/lib/site";

export function PublicDataProblem({ message }: { message: string }) {
  console.error("Data source problem:", message);
  return (
    <Card role="alert" className="max-w-3xl">
      <CardHeader>
        <h1 className="text-2xl">Something went wrong</h1>
      </CardHeader>
      <CardContent>
        <p className="text-base">{PLAIN_PROBLEM}</p>
      </CardContent>
    </Card>
  );
}
