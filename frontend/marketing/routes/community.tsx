import CommunityPage from "@/components/CommunityPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/community");
}

export default function CommunityRoute() {
  return <CommunityPage />;
}
