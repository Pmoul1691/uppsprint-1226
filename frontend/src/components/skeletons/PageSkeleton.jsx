import React from "react";

/**
 * PageSkeleton, single reusable skeleton component for every fetch-on-mount
 * route. Replaces the spinner-on-blank-page pattern that triggers "is this
 * thing even loading?" anxiety.
 *
 * Variants:
 *   - dashboard     : 3-col KPI strip + 2-col main grid
 *   - rooms         : horizontal live strip + card grid
 *   - focus         : sprint rhythm bar + commitment groups
 *   - calendar      : date header + 7-row stacked list
 *   - relationships : 4-row contact list with avatar + buttons
 *   - team          : 3 stat cards + member roster
 *
 * Each variant aims to match the silhouette of the real content so the
 * transition from skeleton to data does not jolt the layout.
 */
const Block = ({ className = "", style }) => (
  <div
    className={`bg-[#dadce0]/40 rounded animate-pulse ${className}`}
    style={style}
    aria-hidden="true"
  />
);

const Card = ({ children, className = "" }) => (
  <div className={`rounded-2xl border border-[#dadce0]/60 bg-white p-6 ${className}`}>
    {children}
  </div>
);

const variants = {
  dashboard: () => (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i}>
            <Block className="h-3 w-16 mb-3" />
            <Block className="h-7 w-12" />
          </Card>
        ))}
      </div>
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-6">
        <Card>
          <Block className="h-4 w-32 mb-5" />
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Block className="h-9 w-9 rounded-full" />
                <Block className="h-3 flex-1" />
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <Block className="h-4 w-24 mb-5" />
          <Block className="h-3 w-full mb-2" />
          <Block className="h-3 w-5/6 mb-2" />
          <Block className="h-3 w-4/6" />
        </Card>
      </div>
    </div>
  ),

  rooms: () => (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
      <div>
        <Block className="h-3 w-24 mb-3" />
        <Block className="h-8 w-64" />
      </div>
      <div className="flex gap-3 overflow-hidden">
        {[0, 1, 2, 3, 4].map((i) => (
          <Card key={i} className="min-w-[220px]">
            <Block className="h-3 w-16 mb-3" />
            <Block className="h-4 w-28 mb-2" />
            <Block className="h-3 w-20" />
          </Card>
        ))}
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Card key={i}>
            <div className="flex items-center gap-3 mb-4">
              <Block className="h-10 w-10 rounded-full" />
              <div className="flex-1">
                <Block className="h-3 w-24 mb-2" />
                <Block className="h-2 w-16" />
              </div>
            </div>
            <Block className="h-4 w-36 mb-2" />
            <Block className="h-3 w-full mb-1" />
            <Block className="h-3 w-3/4" />
          </Card>
        ))}
      </div>
    </div>
  ),

  focus: () => (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Card key={i} className="p-3">
            <Block className="h-2 w-6 mb-2" />
            <Block className="h-3 w-12 mb-1" />
            <Block className="h-2 w-10" />
          </Card>
        ))}
      </div>
      <div className="space-y-4">
        {[0, 1].map((g) => (
          <div key={g}>
            <Block className="h-3 w-40 mb-3" />
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <Card key={i} className="p-4">
                  <Block className="h-3 w-3/4" />
                </Card>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  ),

  calendar: () => (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-5">
      <div className="flex items-center justify-between">
        <Block className="h-6 w-40" />
        <div className="flex gap-2">
          <Block className="h-8 w-20" />
          <Block className="h-8 w-20" />
        </div>
      </div>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <Card key={i} className="flex items-center gap-4">
          <Block className="h-10 w-10 rounded" />
          <div className="flex-1">
            <Block className="h-3 w-1/2 mb-2" />
            <Block className="h-2 w-1/3" />
          </div>
        </Card>
      ))}
    </div>
  ),

  relationships: () => (
    <div className="max-w-4xl mx-auto px-6 py-8 space-y-4">
      <Block className="h-6 w-56 mb-4" />
      <Block className="h-3 w-80 mb-6" />
      {[0, 1, 2, 3, 4].map((i) => (
        <Card key={i} className="flex items-center gap-4">
          <Block className="h-12 w-12 rounded-full" />
          <div className="flex-1">
            <Block className="h-3 w-32 mb-2" />
            <Block className="h-2 w-44" />
          </div>
          <Block className="h-8 w-20 rounded-full" />
        </Card>
      ))}
    </div>
  ),

  team: () => (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      <Card>
        <Block className="h-3 w-16 mb-3" />
        <Block className="h-7 w-56 mb-3" />
        <Block className="h-2 w-full mb-2" />
        <Block className="h-2 w-1/2" />
      </Card>
      <div className="grid grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <Card key={i}>
            <Block className="h-3 w-20 mb-3" />
            <Block className="h-7 w-12" />
          </Card>
        ))}
      </div>
      <Card>
        <Block className="h-3 w-24 mb-4" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-4 py-3 border-b border-[#dadce0]/40 last:border-b-0">
            <Block className="h-9 w-9 rounded-full" />
            <Block className="h-3 w-32" />
            <div className="ml-auto flex gap-2">
              <Block className="h-3 w-8" />
              <Block className="h-3 w-8" />
            </div>
          </div>
        ))}
      </Card>
    </div>
  ),
};

const PageSkeleton = ({ variant = "dashboard" }) => {
  const render = variants[variant] || variants.dashboard;
  return (
    <div
      className="min-h-screen bg-[#ffffff]"
      style={{ fontFamily: "Roboto, sans-serif" }}
      data-testid={`page-skeleton-${variant}`}
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Loading {variant}…</span>
      {render()}
    </div>
  );
};

export default PageSkeleton;
