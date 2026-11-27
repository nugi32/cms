"use client";

import { useEffect, useState, useTransition } from "react";

interface ApiClient {
  id: string;
  name: string;
  origin: string | null;
  createdAt: string;
  expiresAt: string | null;
}

interface ApiResponse {
  success?: boolean;
  error?: string;
  clients?: ApiClient[];
  client?: ApiClient;
  token?: string;
  jwtEnabled?: boolean;
  secretConfigured?: boolean;
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : "Never";
}

export default function ApiClientsPage() {
  const [clients, setClients] = useState<ApiClient[]>([]);
  const [jwtEnabled, setJwtEnabled] = useState<boolean | null>(null);
  const [secretConfigured, setSecretConfigured] = useState<boolean | null>(null);

  const [name, setName] = useState("");
  const [origin, setOrigin] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("365");

  const [error, setError] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function applyResponse(data: ApiResponse) {
    if (data.clients) setClients(data.clients);
    if (data.jwtEnabled !== undefined) setJwtEnabled(data.jwtEnabled);
    if (data.secretConfigured !== undefined) setSecretConfigured(data.secretConfigured);
  }

  useEffect(() => {
    void (async () => {
      const response = await fetch("/api/jwt-clients", { cache: "no-store" });
      if (!response.ok) {
        setError("Unable to load API clients.");
        return;
      }
      applyResponse((await response.json()) as ApiResponse);
    })();
  }, []);

  function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Please give this frontend a name.");
      return;
    }

    startTransition(async () => {
      setError(null);
      setNewToken(null);
      setCopied(false);
      const response = await fetch("/api/jwt-clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, origin, expiresInDays }),
      });
      const data = (await response.json()) as ApiResponse;

      if (!response.ok || !data.success || !data.token || !data.client) {
        setError(data.error ?? "Unable to create client.");
        return;
      }

      applyResponse(data);
      setNewToken({ name: data.client.name, token: data.token });
      setName("");
      setOrigin("");
    });
  }

  function handleRevoke(client: ApiClient) {
    if (
      !window.confirm(
        `Revoke "${client.name}"? Its token stops working and that frontend loses access.`
      )
    ) {
      return;
    }

    startTransition(async () => {
      setError(null);
      const response = await fetch("/api/jwt-clients", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: client.id }),
      });
      const data = (await response.json()) as ApiResponse;
      if (!response.ok || !data.success) {
        setError(data.error ?? "Unable to revoke client.");
        return;
      }
      applyResponse(data);
      setNewToken(null);
    });
  }

  async function copyToken() {
    if (!newToken) return;
    try {
      await navigator.clipboard.writeText(newToken.token);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div>
      <div className="admin-page-header">
        <h1 className="admin-page-title font-display">API Clients (JWT)</h1>
      </div>

      <div className="admin-card" style={{ marginBottom: 24 }}>
        <h2 className="admin-section-title">Status</h2>
        <p className="admin-section-hint">
          Token checking is switched on or off in <code>.env</code> with{" "}
          <code>API_JWT_ENABLED</code>. You can create tokens before turning it on.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
          <span className={`badge ${jwtEnabled ? "badge-yes" : "badge-no"}`}>
            {jwtEnabled === null
              ? "Loading…"
              : jwtEnabled
                ? "JWT required: ON"
                : "JWT required: OFF (API open, CORS only)"}
          </span>
          <span className={`badge ${secretConfigured ? "badge-yes" : "badge-no"}`}>
            {secretConfigured === null
              ? "Loading…"
              : secretConfigured
                ? "API_JWT_SECRET set"
                : "API_JWT_SECRET missing or under 32 chars"}
          </span>
        </div>
        {jwtEnabled && !secretConfigured && (
          <p className="field-error" style={{ marginTop: 12 }}>
            JWT is ON but the secret is not valid — every API request is currently being
            rejected. Set a 32+ character <code>API_JWT_SECRET</code> and restart.
          </p>
        )}
      </div>

      <div className="admin-card" style={{ marginBottom: 24 }}>
        <h2 className="admin-section-title">Add a frontend</h2>
        <p className="admin-section-hint">
          Each frontend gets its own token. Revoke one without affecting the others.
          Browser frontends must also be listed on the CORS page.
        </p>
        <form onSubmit={handleCreate} className="admin-form" style={{ marginTop: 16, maxWidth: 560 }}>
          <div className="field-group">
            <label className="field-label" htmlFor="client-name">
              Name
            </label>
            <input
              id="client-name"
              className="field-input"
              placeholder="Marketing site"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="client-origin">
              Locked to origin (optional)
            </label>
            <input
              id="client-origin"
              className="field-input"
              placeholder="https://example.com"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
            />
            <p className="admin-section-hint">
              If set, browser requests with this token must come from that origin. Server-side
              calls (no Origin header) are not affected.
            </p>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="client-expiry">
              Expires after (days, 1–365)
            </label>
            <input
              id="client-expiry"
              className="field-input"
              type="number"
              min={1}
              max={365}
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
            />
            <p className="admin-section-hint">
              Tokens must expire (max 1 year). Revoke and re-issue to extend.
            </p>
          </div>
          {error && <p className="field-error">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "Working..." : "Create token"}
          </button>
        </form>
      </div>

      {newToken && (
        <div className="admin-card" style={{ marginBottom: 24 }}>
          <h2 className="admin-section-title">Token for “{newToken.name}”</h2>
          <p className="admin-section-hint">
            Copy it now — it is shown only once and cannot be retrieved later. Keep it out of git.
          </p>
          <pre
            className="docs-code font-mono"
            style={{ marginTop: 12, whiteSpace: "pre-wrap", wordBreak: "break-all" }}
          >
            {newToken.token}
          </pre>
          <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyToken()}>
              {copied ? "Copied" : "Copy token"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNewToken(null)}>
              Done
            </button>
          </div>
          <p className="admin-section-hint" style={{ marginTop: 16 }}>
            Usage:
          </p>
          <pre className="docs-code font-mono" style={{ whiteSpace: "pre-wrap" }}>
            {`curl ${typeof window !== "undefined" ? window.location.origin : ""}/api/posts \\\n  -H "Authorization: Bearer <token>"`}
          </pre>
          <p className="admin-section-hint" style={{ marginTop: 12 }}>
            Prefer calling the API from your frontend&apos;s server (Next.js server component / route
            handler) and keep the token in a server-only env var. A token shipped inside browser
            JavaScript can be read by anyone who opens dev tools.
          </p>
        </div>
      )}

      <div className="admin-card">
        <h2 className="admin-section-title">Allowed frontends</h2>
        <div className="admin-table-wrap" style={{ marginTop: 12 }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Origin lock</th>
                <th>Created</th>
                <th>Expires</th>
                <th style={{ width: 120 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {clients.length === 0 && (
                <tr>
                  <td colSpan={5} className="admin-empty-cell">
                    No API clients yet.
                  </td>
                </tr>
              )}
              {clients.map((client) => (
                <tr key={client.id}>
                  <td>{client.name}</td>
                  <td className="font-mono">{client.origin ?? "—"}</td>
                  <td>{formatDate(client.createdAt)}</td>
                  <td>{formatDate(client.expiresAt)}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={pending}
                      onClick={() => handleRevoke(client)}
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
