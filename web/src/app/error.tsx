"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { MapPagePadding } from "@/components/shell/map-page-padding";
import { isOwnerPath, PLAIN_PROBLEM } from "@/lib/site";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Shown in place of a page that failed. On the owner's pages a data source
 * problem is explained in its own words and anything else gets a plain
 * fallback; a visitor reads neither detail (task 336). The check is on
 * `error.name`, because an error thrown on the server arrives here as a copy
 * that is not an instance of `DataSourceError`. Never shows a stack or digest.
 */
export default function ErrorPage({ error, reset }: ErrorPageProps) {
  const isDataProblem = error.name === "DataSourceError";
  const isOwner = isOwnerPath(usePathname());
  const message = typeof error.message === "string" ? error.message.trim() : "";

  useEffect(() => {
    if (!isDataProblem) console.error(error);
  }, [error, isDataProblem]);

  const isOwnerDataProblem = isOwner && isDataProblem;
  const heading = isOwnerDataProblem
    ? "The viewer could not load its data"
    : "Something went wrong";
  let detail: string;
  if (isOwnerDataProblem) {
    detail =
      message ||
      "The data source did not say why. Check the CAFE_DATA_SOURCE setting in .env.local.";
  } else if (isOwner) {
    detail =
      "The viewer hit an unexpected problem. The details are in the browser console and the terminal running the viewer.";
  } else {
    detail = isDataProblem
      ? PLAIN_PROBLEM
      : "This page could not be shown. Please try again in a little while.";
  }

  return (
    <MapPagePadding>
      <Card role="alert" className="max-w-3xl">
        <CardHeader>
          <h1 className="text-2xl">{heading}</h1>
        </CardHeader>
        <CardContent>
          <p className="text-base whitespace-pre-line">{detail}</p>
          {isOwnerDataProblem ? (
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
    </MapPagePadding>
  );
}
