import Link from "next/link";
import { notFound } from "next/navigation";
import { readProductCreatives } from "../../lib/output-reader";

const RATIO_ORDER = ["1:1", "9:16", "16:9"];

const RATIO_WIDTHS: Record<string, string> = {
  "1:1":  "30%",
  "9:16": "20%",
  "16:9": "45%",
};

interface PageProps {
  params:       Promise<{ productId: string }>;
  searchParams: Promise<{ run?: string }>;
}

export default async function ProductPage({ params, searchParams }: PageProps) {
  const { productId }  = await params;
  const { run: runId } = await searchParams;
  const creatives = readProductCreatives(productId, runId);

  if (!creatives) notFound();

  const { manifest, ratios } = creatives;

  // Group creatives by locale
  const byLocale = new Map<string, typeof ratios>();
  for (const item of ratios) {
    if (!byLocale.has(item.locale)) byLocale.set(item.locale, []);
    byLocale.get(item.locale)!.push(item);
  }

  // Sort each locale's ratios into display order
  for (const [locale, items] of byLocale) {
    byLocale.set(locale, [...items].sort(
      (a, b) => RATIO_ORDER.indexOf(a.ratio) - RATIO_ORDER.indexOf(b.ratio)
    ));
  }

  const locales = manifest.locales ?? [...byLocale.keys()];

  return (
    <div>
      {/* Breadcrumb */}
      <div style={{ marginBottom: 20, fontSize: 13, color: "var(--text-muted)" }}>
        <Link href="/">Runs</Link>
        <span style={{ margin: "0 8px" }}>›</span>
        <span style={{ color: "var(--text)" }}>{manifest.productName}</span>
      </div>

      {/* Product metadata */}
      <h1 style={{ fontSize: 22, marginBottom: 6 }}>{manifest.productName}</h1>
      <p style={{ color: "var(--text-muted)", marginBottom: 24, fontSize: 13 }}>
        {locales.join(", ")} · {manifest.region} · via {manifest.generator} ·{" "}
        {new Date(manifest.generatedAt).toLocaleString()}
      </p>

      {/* Original campaign message */}
      <div style={{
        background:   "var(--surface)",
        border:       "1px solid var(--border)",
        borderRadius: "var(--radius)",
        padding:      "14px 16px",
        marginBottom: 32,
      }}>
        <span style={{ color: "var(--text-muted)", fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em" }}>
          Campaign Message
        </span>
        <p style={{ marginTop: 6, fontSize: 16, fontStyle: "italic" }}>
          "{manifest.message}"
        </p>
      </div>

      {/* Creatives grouped by locale */}
      {byLocale.size === 0 ? (
        <p style={{ color: "var(--text-muted)" }}>No creatives found for this product.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 40 }}>
          {locales.map((locale) => {
            const items = byLocale.get(locale) ?? [];
            const localized = manifest.localizations?.[locale];
            return (
              <div key={locale}>
                {/* Locale header */}
                <div style={{
                  display:      "flex",
                  alignItems:   "baseline",
                  gap:          12,
                  marginBottom: 12,
                }}>
                  <h2 style={{ fontSize: 14, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    {locale}
                  </h2>
                  {localized && (
                    <span style={{ fontSize: 13, color: "var(--text-muted)", fontStyle: "italic" }}>
                      "{localized.localizedMessage}"
                    </span>
                  )}
                </div>

                {/* Creative cards for this locale */}
                {items.length === 0 ? (
                  <p style={{ color: "var(--text-muted)", fontSize: 13 }}>No creatives generated.</p>
                ) : (
                  <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
                    {items.map(({ ratio, relativePath }) => (
                      <CreativeCard
                        key={`${locale}-${ratio}`}
                        ratio={ratio}
                        src={`/api/image?path=${encodeURIComponent(relativePath)}`}
                        width={RATIO_WIDTHS[ratio] ?? "30%"}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CreativeCard({ ratio, src, width }: { ratio: string; src: string; width: string }) {
  return (
    <div style={{
      width,
      minWidth: 160,
      background:   "var(--surface)",
      border:       "1px solid var(--border)",
      borderRadius: "var(--radius)",
      overflow:     "hidden",
    }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={`${ratio} creative`}
        style={{ display: "block", width: "100%", height: "auto" }}
      />
      <div style={{
        padding:        "10px 12px",
        display:        "flex",
        alignItems:     "center",
        justifyContent: "space-between",
      }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{ratio}</span>
        <a
          href={src}
          download={`creative-${ratio.replace(":", "x")}.jpg`}
          style={{ fontSize: 12, color: "var(--text-muted)" }}
        >
          Download
        </a>
      </div>
    </div>
  );
}
