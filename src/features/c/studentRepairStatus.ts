// Student filters follow the steps the student can observe or act on.
export const studentRepairLabels = {
  pending_assignment: "待接单",
  processing: "处理中",
  awaiting_feedback: "待我确认",
  closed: "已办结",
} as const;

type StudentRepairStage = keyof typeof studentRepairLabels;

export function studentRepairStage(status: string): StudentRepairStage | undefined {
  switch (status) {
    case "pending_assignment":
    case "awaiting_feedback":
    case "closed":
      return status;
    case "processing":
    case "objection_pending_response":
    case "pending_coordination":
      return "processing";
    case "satisfied":
    case "coordinated_closed":
      return "closed";
  }
}

export function studentRepairLabel(status: string) {
  const stage = studentRepairStage(status);
  return stage ? studentRepairLabels[stage] : "进度待更新";
}
