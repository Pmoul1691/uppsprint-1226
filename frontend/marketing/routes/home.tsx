import { useNavigate } from "react-router";
import LandingPage from "@/components/LandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/");
}

// The home page is prerendered ANONYMOUSLY (user=null), it is the public
// marketing landing page. Logged-in visitors never see it: a pre-paint script
// in root.tsx (gated on pathname === "/") bounces them to the CRA app at /app
// before this renders. CTAs navigate to /auth etc., which the island does not
// own, so the catch-all route hands them off to the CRA app via a full reload.
export default function HomeRoute() {
  const navigate = useNavigate();
  return (
    <LandingPage user={null} onGetStarted={() => navigate("/auth?mode=signup")} />
  );
}
