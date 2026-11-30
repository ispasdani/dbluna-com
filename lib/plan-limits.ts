// Single source of truth for the Free-plan numeric caps (applies equally to
// anonymous local visitors and signed-in Free accounts). Consumed by:
//   - client-side enforcement points (canvas addTable, templates panel,
//     code-editor table-count guard, and diagram-creation/copy guards)
//   - convex/plans.ts's seeded Free-plan `features` metadata
//   - constants/pricing.tsx and onboarding-modal.tsx copy
export const FREE_MAX_TABLES_PER_DIAGRAM = 20;
export const FREE_MAX_DIAGRAMS = 5;
