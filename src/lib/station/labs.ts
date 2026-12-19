// 打ち上げ申請・チーム・年表で使うデータの型

export type LabProposal = {
  id: string;
  theme: string;
  description: string | null;
  proposedBy: { id: string; name: string };
  status: "open" | "launched";
  launchedChannelSlug: string | null;
  createdAt: string;
  launchedAt: string | null;
  supportCount: number;
  supportedByMe: boolean;
};

export type LaunchPageData = {
  workspace: { id: string; slug: string; name: string };
  goal: number;
  proposals: LabProposal[];
};

export type TimelineRoom = {
  channel_id: string;
  name: string;
  slug: string;
  role: "hub" | "lab" | "team";
  color: string;
  parent_channel_id: string | null;
  created_at: string;
};

export type TimelineData = {
  workspace: { id: string; slug: string; name: string };
  station: { title: string; created_at: string };
  rooms: TimelineRoom[];
  launches: { theme: string; channel_id: string | null; launched_at: string }[];
  decisions: { id: string; channel_id: string; content: string; at: string }[];
};
