import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "clean up stale diagram presence",
  { minutes: 10 },
  internal.diagramPresence.cleanupStale
);

crons.interval(
  "erase deleted diagrams",
  { hours: 24 },
  internal.diagramDeletion.eraseDeleted,
  {}
);

export default crons;
