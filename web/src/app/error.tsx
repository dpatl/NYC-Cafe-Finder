"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Shown in place of a page that failed. A data source problem is explained in
 * its own words; anything else gets a plain fallback. The check is on
 * `error.name`, because an error thrown on the server arrives here as a copy
 * that is not an instance of `DataSourceError`. Never shows a stack or digest.
 */
export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const isDataProblem = error.name === "DataSourceError";
  const message = typeof error.message === "string" ? error.message.trim() : "";

  useEffect(() => {
    if (!isDataProblem) console.error(error);
  }, [error, isDataProblem]);

  const heading = isDataProblem
    ? "The viewer could not load its data"
    : "Something went wrong";
  const detail = isDataProblem
    ? message ||
      "The data source did not say why. Check the CAFE_DATA_SOURCE setting in .env.local."
    : "The viewer hit an unexpected problem. The details are in the browser console and the terminal running the viewer.";

  return (
    <Card role="alert" className="max-w-3xl">
      <CardHeader>
        <h1 className="text-2xl font-extrabold tracking-tight">{heading}</h1>
      </CardHeader>
      <CardContent>
        <p className="text-base whitespace-pre-line">{detail}</p>
        {isDataProblem ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Fix the setting, restart the viewer, then try again.
          </p>
        ) : null}
      </CardContent>
      <CardFooter>
        <Button type="button" onClick={reset}>
          Try again
        </Button>
      </CardFooter>
    </Card>
  );
}
