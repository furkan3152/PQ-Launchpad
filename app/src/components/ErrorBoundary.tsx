import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Last line of defence: an error while rendering shows a short message with a way back
 * instead of a blank page. Key files and other browser storage are left untouched.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Qwaddle render error", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="page" role="alert" style={{ padding: "48px 24px", maxWidth: 640, margin: "0 auto" }}>
        <h1 className="h-lg">Something went wrong on this page</h1>
        <p className="muted">
          {error.message || String(error)}. The key files saved in this browser are not changed by this.
        </p>
        <p className="row tight" style={{ gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              window.location.hash = "#/";
              window.location.reload();
            }}
          >
            Go to Explore
          </button>
          <button type="button" className="btn secondary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </p>
      </div>
    );
  }
}
