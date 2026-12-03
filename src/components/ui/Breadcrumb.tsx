import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

interface BreadcrumbProps {
  current: string;
  parent?: { label: string; href: string };
}

export function Breadcrumb({ current, parent }: BreadcrumbProps) {
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      <Link to="/signals/forex">Powersignals</Link>
      <ChevronRight size={13} aria-hidden="true" />
      {parent ? (
        <>
          <Link to={parent.href}>{parent.label}</Link>
          <ChevronRight size={13} aria-hidden="true" />
        </>
      ) : (
        <>
          <Link to="/signals/forex">Signal desks</Link>
          <ChevronRight size={13} aria-hidden="true" />
        </>
      )}
      <span aria-current="page">{current}</span>
    </nav>
  );
}
