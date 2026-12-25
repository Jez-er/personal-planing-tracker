"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [["/", "Огляд"], ["/day", "День"], ["/time", "Час"], ["/planning", "Планування"], ["/backlog", "Беклог"], ["/goals", "Цілі"], ["/report", "Звіт"]] as const;

export function Nav({ modules }: { modules: boolean }) {
  const path = usePathname();
  const links = [...LINKS, ...(modules ? [["/focus", "Фокус і звички"] as const] : []), ["/settings", "Налаштування"] as const];
  return (
    <nav aria-label="Розділи" className="-mx-2 flex max-w-full overflow-x-auto">
      {links.map(([href, name]) => {
        const active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={`px-2 py-2 whitespace-nowrap ${active ? "text-ink border-accent border-b-2 font-medium" : "text-muted hover:text-ink border-b-2 border-transparent"}`}>{name}</Link>
        );
      })}
    </nav>
  );
}
