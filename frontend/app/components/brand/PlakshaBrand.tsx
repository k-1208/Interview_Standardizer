import Image from "next/image";
import { cn } from "@/lib/utils";

/** Plaksha University logo with the product name, for sign-in pages. */
export function PlakshaBrand({ inverse = false, className }: { inverse?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <Image
        src={inverse ? "/plaksha-logo-white.png" : "/plaksha-logo.png"}
        alt="Plaksha University"
        width={450}
        height={136}
        priority
        className="h-10 w-auto"
      />
      <span className={cn("h-8 w-px", inverse ? "bg-white/40" : "bg-primary/30")} aria-hidden />
      <span
        className={cn(
          "text-[11px] font-semibold uppercase leading-tight tracking-[0.16em]",
          inverse ? "text-white/90" : "text-primary"
        )}
      >
        UG Admissions
        <br />
        Interviews
      </span>
    </div>
  );
}
