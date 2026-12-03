import React from "react";
import { isFultonGraceHost } from "@/lib/fultonGraceHost";

export const BrandWord = ({ children = "UpSprint.io", className = "" }) => (
  <span className={`brand-word ${className}`.trim()}>{children}</span>
);

export const BrandText = ({ children }) => {
  if (typeof children !== "string") return children;
  return children.split(/(\b(?:UpSprint\.io|Upsprint(?:\.io)?)\b)/gi).map((part, index) =>
    /^(?:UpSprint\.io|Upsprint(?:\.io)?)$/i.test(part) ? (
      <BrandWord key={`${part}-${index}`}>
        UpSprint.io
      </BrandWord>
    ) : part
  );
};

export const LogoMark = ({ className = "w-8 h-8 text-lg" }) => isFultonGraceHost() ? (
  <img src="/brands/fulton-grace-icon.png" alt="" aria-hidden="true" className={`logo-mark ${className} shrink-0 object-contain`} />
) : (
  <svg
    role="img"
    aria-hidden="true"
    viewBox="0 0 100 100"
    fill="none"
    className={`logo-mark ${className} shrink-0`}
  >
    <g fill="currentColor">
      <circle cx="50" cy="18" r="14" />
      <circle cx="78" cy="34" r="14" />
      <circle cx="78" cy="66" r="14" />
      <circle cx="50" cy="82" r="14" />
      <circle cx="22" cy="66" r="14" />
      <circle cx="22" cy="34" r="14" />
      <circle cx="50" cy="50" r="13" fill="var(--surface)" />
    </g>
  </svg>
);

export default LogoMark;
