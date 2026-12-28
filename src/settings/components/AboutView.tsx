import React, { useState } from "react";
import { Check, Copy, Mail, MousePointerClick } from "lucide-react";
import avatar4rikaUrl from "../../assets/4rika-avatar.png";
import padwheelMarkUrl from "../../assets/padwheel-mark.png";
import { tr } from "../../shared/i18n";
import type { AppLanguage } from "../../shared/types";

interface AboutViewProps {
  language?: AppLanguage;
  onOpenWheel: () => void;
}

export const AboutView: React.FC<AboutViewProps> = ({
  language = "id",
  onOpenWheel,
}) => {
  const [emailCopied, setEmailCopied] = useState(false);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText("Kawanari96@gmail.com");
      setEmailCopied(true);
      window.setTimeout(() => setEmailCopied(false), 2000);
    } catch {
      // Clipboard optional
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -ny * 12, ry: nx * 12 });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0 });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Interactive Crumpled-Paper Editorial Canvas */}
      <section className="about-stage-panel" aria-label={tr(language, "aboutHeading")}>
        <div className="about-editorial-grid">
          {/* Left Column: Story & Motivation */}
          <div className="about-col-left">
            <h2 className="about-script-title">
              <span className="about-highlight-bar" aria-hidden="true" />
              <span style={{ position: "relative" }}>About ME.</span>
            </h2>

            <p className="about-story-copy">
              this is my first project of making this app, and I&apos;m incredibly excited to see it
              come to life. I&apos;ve poured a lot of creativity and effort into designing a
              user-friendly interface that I hope will engage and delight users. The app aims to
              solve real-world problems by offering innovative solutions. I&apos;m learning new
              skills every day, from coding to design, and it&apos;s been a rewarding journey. I
              can&apos;t wait to share the final product with everyone and get feedback to make it
              even better.
            </p>

            <p className="about-story-quote">
              Honestly, my motivation stems from finding joy in my work while making the tasks at
              hand easier.
            </p>
          </div>

          {/* Center Column: Interactive 3D Hover 4rika Portrait + Animated Sparkles + Sticker */}
          <div
            className="about-hero-stage"
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
          >
            {/* Hand-drawn Golden Sparkle Rays */}
            <svg
              className="about-sparkles"
              viewBox="0 0 90 90"
              width="76"
              height="76"
              aria-hidden="true"
            >
              <path
                d="M 52 14 L 58 40"
                stroke="#f5c95c"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M 24 30 L 46 48"
                stroke="#f5c95c"
                strokeWidth="7"
                strokeLinecap="round"
              />
              <path
                d="M 14 58 L 39 62"
                stroke="#f5c95c"
                strokeWidth="6.5"
                strokeLinecap="round"
              />
            </svg>

            <div
              className="about-avatar-card"
              style={{
                transform: `perspective(760px) rotateX(${tilt.rx.toFixed(1)}deg) rotateY(${tilt.ry.toFixed(1)}deg)`,
              }}
            >
              <img
                src={avatar4rikaUrl}
                alt="4rika avatar illustration"
                className="about-avatar-img"
                draggable={false}
              />
            </div>

            {/* Playful Overlapping Name Sticker */}
            <div className="about-name-sticker" tabIndex={0}>
              <div className="about-sticker-top">
                <span className="about-sticker-hello">Hello!</span>
                <span className="about-sticker-sub">my name is</span>
              </div>
              <div className="about-sticker-name">4rika</div>
            </div>
          </div>

          {/* Right Column: Contact & Interactive Launch Pad */}
          <div className="about-col-right">
            <div className="about-contact-block">
              <p className="about-contact-note">{tr(language, "aboutContactPrompt")}</p>
              <div className="about-contact-heading">contact ME @</div>
              <button
                type="button"
                className="about-email-pill"
                onClick={() => void handleCopyEmail()}
              >
                <Mail size={14} />
                <span>Kawanari96@gmail.com</span>
                <span className="about-email-action">
                  {emailCopied ? <Check size={13} /> : <Copy size={13} />}
                  {emailCopied ? tr(language, "aboutCopiedEmail") : tr(language, "aboutCopyEmail")}
                </span>
              </button>
            </div>

            <button
              type="button"
              className="about-try-card"
              onClick={onOpenWheel}
              title={tr(language, "aboutTryHint")}
            >
              <div className="about-try-heading">{tr(language, "aboutTryNow")}</div>
              <div className="about-try-visual">
                <img
                  src={padwheelMarkUrl}
                  alt="PadWheel Logo"
                  className="about-try-logo"
                  draggable={false}
                />
                <span className="about-try-cursor" aria-hidden="true">
                  <MousePointerClick size={22} />
                </span>
              </div>
              <span className="about-try-hint">{tr(language, "aboutTryHint")}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Subtle Crafted Footer Bar */}
      <section className="panel" style={{ padding: "14px 18px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <img src={padwheelMarkUrl} alt="" width={22} height={22} className="brand-mark-img" />
            <strong style={{ fontSize: "0.9rem" }}>{tr(language, "aboutBadge")}</strong>
            <span className="about-tech-pill">Tauri v2</span>
            <span className="about-tech-pill">Rust</span>
            <span className="about-tech-pill">React</span>
          </div>
        </div>
      </section>
    </div>
  );
};
