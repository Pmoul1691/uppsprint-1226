import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/what-is-body-doubling");
}

export default function WhatIsBodyDoublingRoute() {
  return <SeoLandingPage slug="what-is-body-doubling" />;
}
