import { ImageResponse } from "next/og";

export const alt =
  "DBLuna — Visual database schema design, two-way DBML editor, and auto-generated documentation";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const DBLUNA_WORDMARK_PATH =
  "M0 7V0H8.29C9.123 0 9.847 0.14 10.46 0.42C11.08 0.7 11.557 1.097 11.89 1.61C12.23 2.123 12.4 2.733 12.4 3.44V3.56C12.4 4.267 12.23 4.877 11.89 5.39C11.557 5.903 11.08 6.3 10.46 6.58C9.847 6.86 9.123 7 8.29 7H0ZM3.1 4.74H7.99C8.343 4.74 8.627 4.637 8.84 4.43C9.053 4.217 9.16 3.927 9.16 3.56V3.44C9.16 3.073 9.053 2.787 8.84 2.58C8.627 2.367 8.343 2.26 7.99 2.26H3.1V4.74ZM13.272 7V0H23.242C23.962 0 24.508 0.163 24.882 0.49C25.262 0.81 25.452 1.24 25.452 1.78C25.452 2.207 25.322 2.553 25.062 2.82C24.802 3.087 24.395 3.27 23.842 3.37V3.57C24.435 3.623 24.888 3.793 25.202 4.08C25.515 4.36 25.672 4.737 25.672 5.21C25.672 5.743 25.482 6.177 25.102 6.51C24.728 6.837 24.215 7 23.562 7H13.272ZM16.372 2.73H21.862C21.988 2.73 22.088 2.693 22.162 2.62C22.235 2.547 22.272 2.45 22.272 2.33C22.272 2.203 22.232 2.107 22.152 2.04C22.078 1.967 21.982 1.93 21.862 1.93H16.372V2.73ZM16.372 5.07H22.022C22.148 5.07 22.248 5.033 22.322 4.96C22.395 4.887 22.432 4.79 22.432 4.67C22.432 4.543 22.392 4.447 22.312 4.38C22.238 4.307 22.142 4.27 22.022 4.27H16.372V5.07ZM26.494 7V0H29.594V4.68H38.894V7H26.494ZM45.289 7.16C41.155 7.16 39.089 5.83 39.089 3.17V0H42.189V3.07C42.189 4.263 43.222 4.86 45.289 4.86C47.355 4.86 48.389 4.263 48.389 3.07V0H51.489V3.17C51.489 5.83 49.422 7.16 45.289 7.16ZM52.52 7V0H55.58L61.82 3.86V0H64.92V7H61.86L55.62 3.14V7H52.52ZM65.444 7L69.814 0H73.484L77.844 7H74.514L73.914 5.91H69.404L68.774 7H65.444ZM70.734 3.59L70.394 4.19H72.964L72.634 3.59L71.804 1.89H71.604L70.734 3.59Z";

function SchemaCard({
  name,
  accent,
  rows,
}: {
  name: string;
  accent: string;
  rows: Array<{ col: string; type: string; badge?: string }>;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 224,
        borderRadius: 14,
        backgroundColor: "#111827",
        border: "1px solid rgba(255, 255, 255, 0.12)",
        boxShadow: "0 20px 50px rgba(0, 0, 0, 0.45)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "12px 16px",
          backgroundColor: "rgba(255, 255, 255, 0.04)",
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
          borderTop: `4px solid ${accent}`,
        }}
      >
        <div
          style={{
            width: 8,
            height: 8,
            borderRadius: 999,
            backgroundColor: accent,
          }}
        />
        <span
          style={{
            color: "#f9fafb",
            fontSize: 16,
            fontWeight: 700,
          }}
        >
          {name}
        </span>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          padding: "8px 0",
        }}
      >
        {rows.map((r) => (
          <div
            key={r.col}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "6px 16px",
              fontSize: 14,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ color: "#e5e7eb", fontWeight: 500 }}>{r.col}</span>
              {r.badge ? (
                <span
                  style={{
                    color: accent,
                    fontSize: 10,
                    fontWeight: 700,
                    padding: "1px 6px",
                    borderRadius: 4,
                    backgroundColor: "rgba(99, 102, 241, 0.16)",
                  }}
                >
                  {r.badge}
                </span>
              ) : null}
            </div>
            <span style={{ color: "#9ca3af", fontSize: 13 }}>{r.type}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "64px 72px",
          backgroundColor: "#090d16",
          backgroundImage:
            "radial-gradient(circle at 18% 20%, rgba(99, 102, 241, 0.24), transparent 45%), radial-gradient(circle at 85% 75%, rgba(249, 115, 22, 0.2), transparent 45%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        {/* Left copy */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            height: "100%",
            maxWidth: 560,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg
              width="210"
              height="22"
              viewBox="0 0 78 8"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path d={DBLUNA_WORDMARK_PATH} fill="#ffffff" />
            </svg>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                fontSize: 54,
                fontWeight: 800,
                lineHeight: 1.08,
                letterSpacing: "-0.03em",
                color: "#f9fafb",
              }}
            >
              <span>Design, document,</span>
              <span>and share schemas</span>
              <span style={{ color: "#818cf8" }}>visually or in DBML.</span>
            </div>
            <div
              style={{
                fontSize: 22,
                lineHeight: 1.45,
                color: "#9ca3af",
              }}
            >
              Instant local canvas, two-way DBML editor, live DB imports, and
              searchable documentation.
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {["No-login Free tier", "Two-way DBML", "DBML Docs", "Luna AI"].map(
              (pill) => (
                <div
                  key={pill}
                  style={{
                    display: "flex",
                    padding: "8px 14px",
                    borderRadius: 999,
                    fontSize: 14,
                    fontWeight: 600,
                    color: "#d1d5db",
                    backgroundColor: "rgba(255, 255, 255, 0.06)",
                    border: "1px solid rgba(255, 255, 255, 0.12)",
                  }}
                >
                  {pill}
                </div>
              ),
            )}
          </div>
        </div>

        {/* Right visual schema preview */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 28,
            alignItems: "flex-end",
          }}
        >
          <div style={{ display: "flex", marginRight: 110 }}>
            <SchemaCard
              name="users"
              accent="#6366f1"
              rows={[
                { col: "id", type: "uuid", badge: "PK" },
                { col: "email", type: "text", badge: "UQ" },
                { col: "plan_id", type: "uuid", badge: "FK" },
              ]}
            />
          </div>
          <div style={{ display: "flex" }}>
            <SchemaCard
              name="diagrams"
              accent="#f59e0b"
              rows={[
                { col: "id", type: "uuid", badge: "PK" },
                { col: "owner_id", type: "uuid", badge: "FK" },
                { col: "name", type: "text" },
              ]}
            />
          </div>
        </div>
      </div>
    ),
    size,
  );
}
