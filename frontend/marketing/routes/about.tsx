import AboutPage from "@/components/ultradia/AboutPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/about");
}

export default function AboutRoute() {
  return <AboutPage user={null} />;
}
