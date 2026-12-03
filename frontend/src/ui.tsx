import type { ButtonHTMLAttributes, ReactNode } from "react";

const icons = {
  parcel: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z" /><path d="m4 7.5 8 4.6 8-4.6M12 12v9M8 5.3l8 4.6" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /></>,
  list: <><path d="M9 6h12M9 12h12M9 18h12M3 6h2M3 12h2M3 18h2" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  route: <><circle cx="6" cy="6" r="2" /><circle cx="18" cy="18" r="2" /><path d="M8 6h8a3 3 0 0 1 0 6H8a3 3 0 1 0 0 6h8" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M20 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /><circle cx="10" cy="7" r="4" /></>,
  "log-out": <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 4 5 5-5 5m-7-5h12" /></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>,
  refresh: <><path d="M21 3v6h-6M3 21v-6h6M20.6 9a9 9 0 0 0-15.3-4.2L3 7m18 10-2.3 2.2A9 9 0 0 1 3.4 15" /></>,
  "arrow-left": <path d="M19 12H5m7 7-7-7 7-7" />,
  "arrow-right": <path d="M5 12h14m-7-7 7 7-7 7" />,
  "arrow-up-right": <path d="M7 17 17 7M7 7h10v10" />,
  check: <path d="m5 12 4 4L19 6" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
  truck: <><path d="M3 5h12v12H3zM15 9h4l3 4v4h-7" /><circle cx="7" cy="18" r="2" fill="var(--icon-bg, white)" /><circle cx="18" cy="18" r="2" fill="var(--icon-bg, white)" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5m0 4h.01" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  shield: <><path d="M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10Z" /><path d="m9 12 2 2 4-4" /></>,
  "chevron-right": <path d="m9 6 6 6-6 6" />,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
  external: <path d="M13 5h6v6m0-6-9 9m8-1v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof icons;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}

function Brand() {
  return (
    <div className="brand" aria-label="CityParcel">
      <span className="brand-emblem"><Icon name="parcel" size={24} /></span>
      <span>CityParcel</span>
    </div>
  );
}

const roleLabels: Record<string, string> = {
  sender: "Sender",
  courier: "Courier",
  admin: "Administrator",
};

export interface NavItem {
  id: string;
  label: string;
  icon?: IconName;
}

interface AppShellProps {
  role: string;
  email: string;
  nav: NavItem[];
  active: string;
  onNavigate: (id: string) => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function AppShell({ role, email, nav, active, onNavigate, onSignOut, children }: AppShellProps) {
  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace">Skip to content</a>
      <aside className="sidebar">
        <Brand />
        <nav className="sidebar-nav" aria-label="Workspace">
          {nav.map((item) => (
            <button
              key={item.id}
              type="button"
              className="nav-item"
              aria-current={active === item.id ? "page" : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <Icon name={item.icon ?? "grid"} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-account">
          <div className="account-card" role="group" aria-label={`${roleLabels[role] ?? role}: ${email}`}>
            <span className="account-avatar" aria-hidden="true">{email.charAt(0).toUpperCase()}</span>
            <div className="account-labels">
              <strong>{roleLabels[role] ?? role}</strong>
              <span title={email}>{email}</span>
            </div>
          </div>
          <button type="button" className="nav-item signout" onClick={onSignOut}>
            <Icon name="log-out" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>
      <main className="workspace" id="workspace" tabIndex={-1}>
        <div className="workspace-inner">{children}</div>
      </main>
    </div>
  );
}

export function AuthShell({ heading, description, children }: {
  heading: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <main className="auth-shell">
      <div className="auth-brand"><Brand /></div>
      <section className="auth-card" aria-labelledby="auth-heading">
        <header className="auth-header">
          <h1 id="auth-heading">{heading}</h1>
          {description && <p>{description}</p>}
        </header>
        {children}
      </section>
    </main>
  );
}

export function PageHeader({ eyebrow, title, description, action }: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="page-description">{description}</p>}
      </div>
      {action && <div className="page-action">{action}</div>}
    </header>
  );
}

export function Panel({ title, description, action, children, className }: {
  title?: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={["panel", className].filter(Boolean).join(" ")}>
      {(title || description || action) && (
        <div className="panel-heading">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {action && <div className="panel-action">{action}</div>}
        </div>
      )}
      <div className="panel-body">{children}</div>
    </section>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: IconName;
};

export function Button({ variant = "primary", icon, className, children, type = "button", ...props }: ButtonProps) {
  return (
    <button type={type} className={["button", `button--${variant}`, className].filter(Boolean).join(" ")} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

const statusLabels: Record<string, string> = {
  CREATED: "Created",
  ASSIGNED: "Assigned",
  PICKED_UP: "Picked up",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

function statusKey(status: string) {
  return status.toUpperCase().replaceAll(" ", "_");
}

export function StatusBadge({ status }: { status: string }) {
  const key = statusKey(status);
  const badgeState = key in statusLabels ? key.toLowerCase() : "unknown";
  return <span className={`status-badge status--${badgeState}`}>{statusLabels[key] ?? status}</span>;
}

export function Notice({ tone = "info", children }: {
  tone?: "info" | "success" | "warning" | "error";
  children: ReactNode;
}) {
  return (
    <div className={`notice notice--${tone}`} role={tone === "error" ? "alert" : "status"}>
      <Icon name={tone === "success" ? "check" : "alert"} />
      <div>{children}</div>
    </div>
  );
}

export function EmptyState({ title, description, action, icon = "parcel" }: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon"><Icon name={icon} size={24} /></span>
      <p className="empty-title">{title}</p>
      {description && <p>{description}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export interface TimelineItem {
  id: string | number;
  title: string;
  status?: string;
  timestamp?: string;
  description?: string;
}

const eventIcons: Record<string, IconName> = {
  CREATED: "parcel",
  ASSIGNED: "shield",
  PICKED_UP: "truck",
  DELIVERED: "check",
  CANCELLED: "close",
};

const eventDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

function formatTime(value: string) {
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? value : eventDate.format(time);
}

export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="timeline" aria-label="Tracking history">
      {items.map((item, index) => {
        const icon = item.status ? eventIcons[statusKey(item.status)] : undefined;
        return (
          <li key={item.id} className={index === items.length - 1 ? "timeline-current" : undefined}>
            <span className="timeline-marker"><Icon name={icon ?? "clock"} size={16} /></span>
            <div className="timeline-entry">
              <div className="timeline-title">
                <strong>{item.title}</strong>
                {item.timestamp && <time dateTime={item.timestamp}>{formatTime(item.timestamp)}</time>}
              </div>
              {item.description && <p>{item.description}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
