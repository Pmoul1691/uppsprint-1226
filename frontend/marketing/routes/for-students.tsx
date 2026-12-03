import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/for-students");
}

export default function ForStudentsRoute() {
  return <SeoLandingPage slug="for-students" />;
}
