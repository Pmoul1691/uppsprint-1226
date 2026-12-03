import SciencePage from "@/components/ultradia/SciencePage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/science");
}

export default function ScienceRoute() {
  return <SciencePage user={null} />;
}
