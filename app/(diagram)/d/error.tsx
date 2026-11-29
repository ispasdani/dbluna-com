"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DiagramError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[diagram/error]", error);
  }, [error]);

  return (
    <main className="h-screen flex items-center justify-center bg-background text-foreground px-4">
      <div className="max-w-md w-full rounded-xl border border-border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertTriangle className="size-5" aria-hidden />
        </div>
        <h1 className="text-lg font-semibold">The editor ran into an error</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your diagrams saved in this browser are safe. Reload the editor to
          recover, or return to your diagrams.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Button onClick={reset} size="sm">
            <RotateCcw className="size-4 mr-1.5" aria-hidden />
            Reload editor
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/d">Back to diagrams</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
