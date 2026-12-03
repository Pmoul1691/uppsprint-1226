import WhatIsVirtualCoworkingPage from "@/components/WhatIsVirtualCoworkingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/what-is-virtual-coworking");
}

export default function WhatIsVirtualCoworkingRoute() {
  return <WhatIsVirtualCoworkingPage />;
}
