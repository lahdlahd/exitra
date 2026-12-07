/** A "?" next to a page title that opens a short plain-language panel. No JavaScript needed (<details>). */
export function Help({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="help">
      <summary aria-label={`Help: ${label}`} title={`Help: ${label}`}>?</summary>
      <div className="card help-pop">{children}</div>
    </details>
  );
}

/** Page title with its help icon on the same line; the help panel opens full width under the title. */
export function TitleWithHelp({ title, label, children }: { title: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="title-row">
      <h1>{title}</h1>
      <Help label={label}>{children}</Help>
    </div>
  );
}
