/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as aiChatMessages from "../aiChatMessages.js";
import type * as aiSpend from "../aiSpend.js";
import type * as crons from "../crons.js";
import type * as devBilling from "../devBilling.js";
import type * as diagramContents from "../diagramContents.js";
import type * as diagramDeletion from "../diagramDeletion.js";
import type * as diagramInvites from "../diagramInvites.js";
import type * as diagramMembers from "../diagramMembers.js";
import type * as diagramPresence from "../diagramPresence.js";
import type * as diagramVersions from "../diagramVersions.js";
import type * as diagrams from "../diagrams.js";
import type * as guards from "../guards.js";
import type * as http from "../http.js";
import type * as legal from "../legal.js";
import type * as migrations from "../migrations.js";
import type * as plans from "../plans.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  aiChatMessages: typeof aiChatMessages;
  aiSpend: typeof aiSpend;
  crons: typeof crons;
  devBilling: typeof devBilling;
  diagramContents: typeof diagramContents;
  diagramDeletion: typeof diagramDeletion;
  diagramInvites: typeof diagramInvites;
  diagramMembers: typeof diagramMembers;
  diagramPresence: typeof diagramPresence;
  diagramVersions: typeof diagramVersions;
  diagrams: typeof diagrams;
  guards: typeof guards;
  http: typeof http;
  legal: typeof legal;
  migrations: typeof migrations;
  plans: typeof plans;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
