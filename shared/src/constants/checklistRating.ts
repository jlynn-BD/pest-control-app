// The technician's rating of a checklist item: Satisfactory, Medium or Needs Attention
// (or not applicable). Medium and Needs Attention both mean there is an issue to write up.

export const isFlaggedStatus = (status: string | null | undefined): boolean => status === "NEEDS_ATTENTION" || status === "MEDIUM";

// The severity an issue raised from a flagged item gets, so the two always agree.
export const severityForStatus = (status: string | null | undefined): "HIGH" | "MEDIUM" => (status === "NEEDS_ATTENTION" ? "HIGH" : "MEDIUM");

// Report order within an area: most urgent first.
export const STATUS_PRIORITY: Record<string, number> = { NEEDS_ATTENTION: 0, MEDIUM: 1, SATISFACTORY: 2, NOT_APPLICABLE: 3 };
