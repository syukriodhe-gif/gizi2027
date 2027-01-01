import React from "react";

interface DataCardProps {
  title?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function DataCard({
  title,
  subtitle,
  rightSlot,
  children,
  className = "",
}: DataCardProps) {
  return (
    <section
      className={`rounded-2xl border border-slate-200 bg-white shadow-2xs ${className}`}
    >
      {(title || rightSlot) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            {title && (
              <h2 className="text-sm font-bold text-slate-900">{title}</h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
          {rightSlot}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
