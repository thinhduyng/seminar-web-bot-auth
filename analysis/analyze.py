#!/usr/bin/env python3
"""Reads results/*.csv -> tables (CSV + Markdown) and figures (PNG, 150 dpi).

Every number in REPORT.md comes from the files this script writes:
  results/main_table.csv|md, results/summary_table_en.md, results/rejection_by_scenario.md,
  results/latency_table.csv|md, results/microbench.md, results/checks.md, results/fig*.png
"""
import glob
import gzip
import json
import os
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "results")

# Reference categorical palette (validated: scripts/validate_palette.js, light mode).
C = {"blue": "#257de0", "orange": "#f47230", "aqua": "#00b894", "yellow": "#f2a600",
     "magenta": "#ee7fac", "green": "#008a17", "violet": "#6a4ce2", "gray": "#8c8c8c"}
TEXT, TEXT2, GRID = "#191919", "#666666", "#e6e6e6"
# Color follows the entity in every figure.
ENTITY_COLOR = {"B0": C["gray"], "B1": C["blue"], "B2": C["orange"], "W1": C["aqua"], "W2": C["yellow"]}
SEQ_BLUE = ["#9cc3f2", "#5b9be8", "#1f5fae"]  # p50 / p95 / p99: one hue light->dark

plt.rcParams.update({
    "font.size": 10, "axes.edgecolor": TEXT2, "axes.labelcolor": TEXT, "xtick.color": TEXT2,
    "ytick.color": TEXT2, "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.8, "axes.axisbelow": True,
    "legend.frameon": False, "figure.dpi": 150, "savefig.dpi": 150, "savefig.bbox": "tight",
})

MECH_LABEL = {
    "ua": "User-Agent allowlist", "ip": "IP allowlist", "ip-xff-misconfig": "IP allowlist (trusts X-Forwarded-For, misconfig)",
    "wba-nonce-off": "Web Bot Auth (nonce off)", "wba-nonce-memory": "Web Bot Auth (nonce memory)",
    "wba-nonce-redis": "Web Bot Auth (nonce redis)",
}
MAIN_ROWS = [("User-Agent allowlist", "ua", "B1"), ("IP allowlist", "ip", "B2"),
             ("Web Bot Auth (nonce off)", "wba-nonce-off", "W2"), ("Web Bot Auth (nonce memory)", "wba-nonce-memory", "W1")]
CONFIG_LABEL = {
    "B0": "B0 none", "B1": "B1 UA allowlist (50 regex)", "B2": "B2 IP allowlist (100 CIDR)",
    "W1": "W1 WBA ed25519, warm cache, nonce memory", "W2": "W2 WBA, nonce off", "W3": "W3 WBA, nonce redis",
    "W4-cold-0ms": "W4 WBA, cold key cache, directory +0 ms", "W4-cold-20ms": "W4 WBA, cold key cache, directory +20 ms",
    "W5": "W5 WBA rsa-pss-sha512", "W6-S3": "W6 reject path: tampered sig (S3)", "W6-S4": "W6 reject path: unknown key (S4)",
    "W6-S6": "W6 reject path: expired (S6)", "B2x-10": "B2x IP allowlist 10 CIDR", "B2x-1000": "B2x IP allowlist 1,000 CIDR",
    "B2x-10000": "B2x IP allowlist 10,000 CIDR",
}
CHECKS = []


def check(name, ok, detail=""):
    CHECKS.append((name, "PASS" if ok else "FAIL", detail))


def md_table(df):
    cols = list(df.columns)
    out = ["| " + " | ".join(str(c) for c in cols) + " |", "|" + "|".join("---" for _ in cols) + "|"]
    for _, r in df.iterrows():
        out.append("| " + " | ".join(str(r[c]) for c in cols) + " |")
    return "\n".join(out) + "\n"


def f3(x):
    """ms with 3 decimals, or 2 significant digits for sub-10-microsecond values."""
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return "N/A"
    return f"{x:.2g}" if abs(x) < 0.01 else f"{x:.3f}"


def fpct(x):
    return f"+{x:,.0f}%"


# ---------------------------------------------------------------- Experiment A
def correctness():
    raw = pd.read_csv(os.path.join(RES, "correctness_raw.csv"))
    raw["rejected"] = raw["side_effect_delta"] == 0
    bug = raw[(raw.counted == 1) & (raw.http_status == 403) & (raw.side_effect_delta != 0)]
    check("No 403 with side effect (bug check)", len(bug) == 0, f"{len(bug)} rows")
    mism = raw[(raw.counted == 1) & (raw.rejected != (raw.http_status != 200))]
    check("HTTP status agrees with side-effect decision", len(mism) == 0, f"{len(mism)} mismatches")

    sp = raw[(raw.counted == 1) & (raw.scenario != "L1")]
    per = sp.groupby(["mechanism", "attacker_pos", "scenario"]).agg(attempted=("rejected", "size"), rejected=("rejected", "sum")).reset_index()
    agg = sp.groupby(["mechanism", "attacker_pos"]).agg(attempted=("rejected", "size"), rejected=("rejected", "sum")).reset_index()
    legit = raw[raw.scenario == "L1"].groupby("mechanism").agg(attempted=("rejected", "size"), rejected=("rejected", "sum")).reset_index()
    legit["accepted"] = legit.attempted - legit.rejected
    for d in (per, agg):
        d["pct"] = 100 * d.rejected / d.attempted

    # cross-check against the summary written by src/correctness.mjs
    js = pd.read_csv(os.path.join(RES, "correctness_summary.csv"))
    ja = js[js.level == "aggregate"].set_index(["mechanism", "attacker_pos"])
    ok = all(int(ja.loc[(r.mechanism, r.attacker_pos), "rejected"]) == r.rejected for r in agg.itertuples())
    check("correctness_summary.csv matches recomputation from correctness_raw.csv", ok)

    # sanity checks from the plan
    g = per.set_index(["mechanism", "attacker_pos", "scenario"])
    for pos in agg.attacker_pos.unique():
        check(f"wba nonce memory rejects 100% S7 ({pos})", g.loc[("wba-nonce-memory", pos, "S7"), "pct"] == 100)
        check(f"wba nonce off accepts S7 ({pos})", g.loc[("wba-nonce-off", pos, "S7"), "rejected"] == 0)
        check(f"wba rejects S8 ({pos})", g.loc[("wba-nonce-memory", pos, "S8"), "pct"] == 100 and g.loc[("wba-nonce-off", pos, "S8"), "pct"] == 100)
    check("Legit (L1) acceptance 100% for every mechanism", bool((legit.accepted == legit.attempted).all()))

    # detail table: scenario x (mechanism, position)
    mechs = [m for m in MECH_LABEL if m in set(per.mechanism)]
    positions = [p for p in ["outside", "shared-egress"] if p in set(per.attacker_pos)]
    rows = []
    reasons = sp[sp.rejected].groupby(["mechanism", "scenario"])["reason"].agg(lambda s: s.mode().iat[0]).to_dict()
    for sid in sorted(per.scenario.unique()):
        row = {"Scenario": sid}
        for m in mechs:
            for p in positions:
                r = g.loc[(m, p, sid)]
                row[f"{m} / {p}"] = f"{int(r.rejected)}/{int(r.attempted)} ({r.pct:.0f}%)"
        rows.append(row)
    total = {"Scenario": "**S1–S9**"}
    ag = agg.set_index(["mechanism", "attacker_pos"])
    for m in mechs:
        for p in positions:
            r = ag.loc[(m, p)]
            total[f"{m} / {p}"] = f"**{int(r.rejected)}/{int(r.attempted)} ({r.pct:.1f}%)**"
    rows.append(total)
    det = pd.DataFrame(rows)
    reason_rows = []
    for m in [m for m in mechs if m.startswith("wba")][:2]:
        for sid in sorted(per.scenario.unique()):
            reason_rows.append({"Mechanism": m, "Scenario": sid, "Most common reject reason": reasons.get((m, sid), "— (accepted)")})
    with open(os.path.join(RES, "rejection_by_scenario.md"), "w") as fh:
        fh.write("Rejected/attempted (%). A request is *rejected* iff the protected side effect did not run.\n\n")
        fh.write(md_table(det))
        fh.write("\nReject reasons logged by the origin (Web Bot Auth):\n\n")
        fh.write(md_table(pd.DataFrame(reason_rows)))
    det.to_csv(os.path.join(RES, "rejection_by_scenario.csv"), index=False)
    return per, agg, legit


# ---------------------------------------------------------------- Experiment B
RUNS = {"n": 0, "duration": 0}  # filled in by latency(): repetitions per config and measured seconds per run


def runs_label():
    return f"{RUNS['n']} runs"


def latency():
    lat = pd.read_csv(os.path.join(RES, "latency_summary.csv"))
    main = lat[lat.phase.isin(["core", "ext"])]
    g = main.groupby("config")
    tab = pd.DataFrame({
        "reps": g.size(), "rate": g.rate.first(), "n_median": g.n.median(),
        "p50": g.p50_ms.median(), "p95": g.p95_ms.median(), "p95_min": g.p95_ms.min(), "p95_max": g.p95_ms.max(),
        "p99": g.p99_ms.median(), "mean": g.mean_ms.median(), "max": g.max_ms.max(),
        "client_p50": g.client_p50_ms.median(), "client_p95": g.client_p95_ms.median(), "client_p99": g.client_p99_ms.median(),
        "errors_total": g.errors.sum(), "sent_total": g.sent.sum(), "achieved_rps": g.achieved_rps.median(),
    })
    b0 = tab.loc["B0", "p95"]
    tab["p95_overhead_ms"] = tab.p95 - b0
    tab["p95_overhead_pct"] = 100 * (tab.p95 - b0) / b0
    order = [c for c in CONFIG_LABEL if c in tab.index]
    tab = tab.loc[order]
    tab.to_csv(os.path.join(RES, "latency_table.csv"))
    RUNS["n"] = int(tab.reps.max())
    RUNS["duration"] = int(round(float((main.n / main.rate).median())))
    for c in tab.index:
        reps = int(tab.loc[c, "reps"])
        check(f"{c}: {RUNS['n']} repetitions", reps >= 3 and reps == RUNS["n"], f"{reps} reps")
        err = tab.loc[c, "errors_total"] / tab.loc[c, "sent_total"]
        check(f"{c}: errors < 1%", err < 0.01, f"{100 * err:.3f}%")
    core = [c for c in ["B0", "B1", "B2", "W1"] if c in tab.index]
    check("p95 of B0 is the smallest of the CORE configs", tab.loc["B0", "p95"] == tab.loc[core, "p95"].min(),
          ", ".join(f"{c}={tab.loc[c, 'p95']:.4f}" for c in core))
    check("p95 of W1 > p95 of B1", tab.loc["W1", "p95"] > tab.loc["B1", "p95"])

    mdt = pd.DataFrame({
        "Config": [CONFIG_LABEL[c] for c in tab.index],
        "R (req/s)": tab.rate.astype(int),
        "n (median)": tab.n_median.astype(int),
        "achieved req/s": tab.achieved_rps.map(lambda x: f"{x:,.0f}"),
        "p50 ms": tab.p50.map(f3), f"p95 ms (median [min–max] of {RUNS['n']})": [f"{f3(tab.loc[c, 'p95'])} [{f3(tab.loc[c, 'p95_min'])}–{f3(tab.loc[c, 'p95_max'])}]" for c in tab.index],
        "p99 ms": tab.p99.map(f3), "mean ms": tab["mean"].map(f3), "max ms": tab["max"].map(lambda x: f"{x:.2f}"),
        "p95 overhead vs B0": [f"+{f3(tab.loc[c, 'p95_overhead_ms'])} ms ({fpct(tab.loc[c, 'p95_overhead_pct'])})" if c != "B0" else "—" for c in tab.index],
        "client p95 / p99 ms": [f"{tab.loc[c, 'client_p95']:.2f} / {tab.loc[c, 'client_p99']:.2f}" for c in tab.index],
        "errors": [f"{int(tab.loc[c, 'errors_total'])}/{int(tab.loc[c, 'sent_total'])}" for c in tab.index],
    })
    with open(os.path.join(RES, "latency_table.md"), "w") as fh:
        fh.write(f"Server-side t_auth (ms). Median across {runs_label()}; max = largest single sample across runs. W6 rows are reject-path traffic (expected 403s are not errors). "
                 "Overhead % is relative to B0's p95, which is ~0.1 µs, so the % values are huge and not meaningful on their own; read the ms column. "
                 "A config whose client p99 is far above the others could not keep up with R (requests queued at the client).\n\n")
        fh.write(md_table(mdt))
    return lat, tab


def repro(lat, tab):
    rp = lat[lat.phase == "repro"]
    rows = []
    for c in ["B1", "W1"]:
        r = rp[rp.config == c]
        if r.empty:
            continue
        new, med = float(r.p95_ms.iloc[-1]), float(tab.loc[c, "p95"])
        dev = 100 * (new - med) / med
        rows.append({"config": c, "main_runs": RUNS["n"], "p95_median_main_ms": round(med, 4), "p95_rerun_ms": round(new, 4), "deviation_pct": round(dev, 1),
                     "status": "UNSTABLE" if abs(dev) > 15 else "stable"})
    df = pd.DataFrame(rows)
    df.to_csv(os.path.join(RES, "repro_check.csv"), index=False)
    return df


def ladder(lat):
    ld = lat[lat.phase.str.startswith("ladder")]
    if ld.empty:
        return None
    t = ld.groupby(["config", "rate"]).agg(p95=("p95_ms", "median"), p95_min=("p95_ms", "min"), p95_max=("p95_ms", "max"),
                                           p99=("p99_ms", "median"), client_p99=("client_p99_ms", "median"),
                                           errors=("errors", "sum"), sent=("sent", "sum"), phase=("phase", "first")).reset_index()
    t.to_csv(os.path.join(RES, "ladder_table.csv"), index=False)
    return t


def microbench():
    mb = pd.read_csv(os.path.join(RES, "microbench.csv"))
    out = mb[["case", "nonce_store", "n", "p50_ms", "p95_ms", "p99_ms", "mean_ms", "max_ms"]].copy()
    for c in ["p50_ms", "p95_ms", "p99_ms", "mean_ms"]:
        out[c] = out[c].map(lambda x: f"{x:.4f}")
    out["max_ms"] = out["max_ms"].map(lambda x: f"{x:.2f}")
    with open(os.path.join(RES, "microbench.md"), "w") as fh:
        fh.write("In-process `verify()` (no HTTP), 5,000 warm-up + 50,000 measured calls, one CPU core.\n\n")
        fh.write(md_table(out))
    return mb


# ---------------------------------------------------------------- figures
def label_bars(ax, bars, fmt):
    for b in bars:
        h = b.get_height()
        ax.annotate(fmt(h), (b.get_x() + b.get_width() / 2, h), xytext=(0, 2), textcoords="offset points",
                    ha="center", va="bottom", fontsize=7.5, color=TEXT)


def fig1(agg):
    mechs = [m for m in MECH_LABEL if m in set(agg.mechanism)]
    a = agg.set_index(["mechanism", "attacker_pos"])
    x = np.arange(len(mechs))
    w = 0.38
    fig, ax = plt.subplots(figsize=(9, 3.8))
    for i, (pos, col, lab) in enumerate([("outside", C["blue"], "attacker outside egress (127.0.0.2)"),
                                         ("shared-egress", C["orange"], "attacker on shared egress (127.0.0.1)")]):
        vals = [a.loc[(m, pos), "pct"] if (m, pos) in a.index else np.nan for m in mechs]
        bars = ax.bar(x + (i - 0.5) * (w + 0.02), vals, w, color=col, label=lab)
        label_bars(ax, bars, lambda v: f"{v:.1f}%")
    short = {"ua": "UA allowlist", "ip": "IP allowlist", "ip-xff-misconfig": "IP allowlist\n+ trusts XFF\n(misconfig)",
             "wba-nonce-off": "Web Bot Auth\nnonce off", "wba-nonce-memory": "Web Bot Auth\nnonce memory", "wba-nonce-redis": "Web Bot Auth\nnonce redis"}
    ax.set_xticks(x, [short[m] for m in mechs], fontsize=8)
    ax.set_ylabel("% spoofed requests rejected (S1–S9)")
    ax.set_ylim(0, 110)
    ax.legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncols=2, fontsize=8)
    ax.set_title("Security efficacy: spoofed requests rejected before the side effect", loc="left", fontsize=11, color=TEXT, pad=24)
    fig.savefig(os.path.join(RES, "fig1_rejection.png"))
    plt.close(fig)


def fig2(tab):
    cfgs = ["B0", "B1", "B2", "W1"]
    x = np.arange(len(cfgs))
    w = 0.26
    fig, ax = plt.subplots(figsize=(8, 3.8))
    for i, (k, col) in enumerate(zip(["p50", "p95", "p99"], SEQ_BLUE)):
        vals = [tab.loc[c, k] for c in cfgs]
        bars = ax.bar(x + (i - 1) * (w + 0.02), vals, w, color=col, label=k)
        label_bars(ax, bars, lambda v: f"{v:.3f}" if v >= 0.01 else f"{v * 1000:.1f}µs")
    ax.set_yscale("log")
    ax.set_xticks(x, [CONFIG_LABEL[c].replace(" (", "\n(").replace(", ", "\n", 1) for c in cfgs], fontsize=8)
    ax.set_ylabel("server-side t_auth (ms, log scale)")
    ax.legend(loc="upper left", ncols=3)
    ax.set_title(f"Verification latency at R = {int(tab.loc['B0', 'rate'])} req/s (median of {runs_label()})", loc="left", fontsize=11, color=TEXT)
    fig.savefig(os.path.join(RES, "fig2_latency_pct.png"))
    plt.close(fig)


def load_raw(config):
    files = sorted(glob.glob(os.path.join(RES, "latency_raw", f"core_{config}_r*_rep*_server.csv.gz")))
    arrs = []
    for f in files:
        with gzip.open(f, "rt") as fh:
            arrs.append(pd.read_csv(fh)["t_auth_ms"].to_numpy())
    return np.concatenate(arrs) if arrs else np.array([])


def fig3():
    fig, ax = plt.subplots(figsize=(8, 3.8))
    for c in ["B0", "B1", "B2", "W1"]:
        v = np.sort(load_raw(c))
        if v.size == 0:
            continue
        y = np.arange(1, v.size + 1) / v.size
        ax.plot(np.maximum(v, 1e-5), y, lw=2, color=ENTITY_COLOR[c], label=f"{CONFIG_LABEL[c]} (n={v.size:,})")
    ax.set_xscale("log")
    ax.axhline(0.95, color=TEXT2, lw=0.8, ls="--")
    ax.annotate("p95", (1.2e-5, 0.955), fontsize=8, color=TEXT2)
    ax.set_xlabel("server-side t_auth (ms, log scale)")
    ax.set_ylabel("CDF")
    ax.legend(loc="lower right", fontsize=7.5)
    ax.set_title(f"CDF of verification time, all {runs_label()} pooled", loc="left", fontsize=11, color=TEXT)
    fig.savefig(os.path.join(RES, "fig3_cdf.png"))
    plt.close(fig)


def fig4(tab):
    cfgs = [c for c in ["W1", "W2", "W3", "W4-cold-0ms", "W4-cold-20ms", "W5", "W6-S3", "W6-S4", "W6-S6"] if c in tab.index]
    if len(cfgs) < 2:
        return
    fig, ax = plt.subplots(figsize=(9, 3.8))
    x = np.arange(len(cfgs))
    vals = tab.loc[cfgs, "p95"].to_numpy()
    err = np.vstack([vals - tab.loc[cfgs, "p95_min"].to_numpy(), tab.loc[cfgs, "p95_max"].to_numpy() - vals])
    ax.bar(x, vals, 0.6, color=C["aqua"], yerr=err, ecolor=TEXT2, capsize=3)
    tops = tab.loc[cfgs, "p95_max"].to_numpy()
    for xi, v, t in zip(x, vals, tops):
        ax.annotate(f"{v:.3f}", (xi, t), xytext=(0, 3), textcoords="offset points", ha="center", va="bottom", fontsize=7.5, color=TEXT)
    ax.set_yscale("log")
    ax.set_ylim(top=max(tops) * 4)
    short = {"W1": "W1\nbaseline", "W2": "W2\nnonce off", "W3": "W3\nnonce redis", "W4-cold-0ms": "W4 cold\n+0 ms",
             "W4-cold-20ms": "W4 cold\n+20 ms *", "W5": "W5\nRSA-PSS", "W6-S3": "W6 reject\nS3 bad sig",
             "W6-S4": "W6 reject\nS4 unk. key", "W6-S6": "W6 reject\nS6 expired"}
    ax.set_xticks(x, [short[c] for c in cfgs], fontsize=7.5)
    if "W4-cold-20ms" in cfgs:
        r = tab.loc["W4-cold-20ms"]
        fig.text(0.01, -0.04, f"* could not sustain R: achieved {r.achieved_rps:,.0f} of {int(r.rate):,} req/s; client p99 {r.client_p99 / 1000:.1f} s (queued at the client).",
                 fontsize=7.5, color=TEXT2)
    ax.set_ylabel("p95 t_auth (ms, log scale)")
    ax.set_title(f"Web Bot Auth p95 by factor (median, whiskers = min–max of {runs_label()})", loc="left", fontsize=11, color=TEXT)
    fig.savefig(os.path.join(RES, "fig4_factors.png"))
    plt.close(fig)


def fig5(ld):
    if ld is None:
        return
    fig, ax = plt.subplots(figsize=(8, 3.8))
    for c in ["B1", "W1"]:
        d = ld[ld.config == c].sort_values("rate")
        if d.empty:
            continue
        ax.errorbar(d.rate, d.p95, yerr=[d.p95 - d.p95_min, d.p95_max - d.p95], marker="o", ms=6, lw=2, capsize=3,
                    color=ENTITY_COLOR[c], label=CONFIG_LABEL[c])
        last = d.iloc[-1]
        ax.annotate(f"{last.p95:.3f}", (last.rate, last.p95), xytext=(6, 0), textcoords="offset points", fontsize=8, color=TEXT, va="center")
    ax.set_yscale("log")
    ax.set_xlabel("offered load R (req/s)")
    ax.set_ylabel("p95 t_auth (ms, log scale)")
    ax.legend(loc="upper left", fontsize=8)
    ax.set_title("p95 verification latency vs offered load", loc="left", fontsize=11, color=TEXT)
    fig.savefig(os.path.join(RES, "fig5_ladder.png"))
    plt.close(fig)


# ---------------------------------------------------------------- main table
def main_table(agg, legit, tab):
    a = agg.set_index(["mechanism", "attacker_pos"])
    lg = legit.set_index("mechanism")
    rows = []
    for label, mech, cfg in MAIN_ROWS:
        def rej(pos):
            if (mech, pos) not in a.index:
                return "N/A", np.nan
            r = a.loc[(mech, pos)]
            return f"{r.pct:.1f}% ({int(r.rejected)}/{int(r.attempted)})", r.pct
        o_s, o = rej("outside")
        s_s, s = rej("shared-egress")
        la = lg.loc[mech]
        has = cfg in tab.index
        rows.append({
            "Mechanism": label, "config": cfg,
            "rejected_outside_pct": o, "rejected_shared_pct": s, "legit_accepted_pct": 100 * la.accepted / la.attempted,
            "p50_ms": tab.loc[cfg, "p50"] if has else np.nan, "p95_ms": tab.loc[cfg, "p95"] if has else np.nan,
            "p99_ms": tab.loc[cfg, "p99"] if has else np.nan, "p95_overhead_ms": tab.loc[cfg, "p95_overhead_ms"] if has else np.nan,
            "p95_overhead_pct": tab.loc[cfg, "p95_overhead_pct"] if has else np.nan,
            "_o": o_s, "_s": s_s, "_l": f"{100 * la.accepted / la.attempted:.0f}% ({int(la.accepted)}/{int(la.attempted)})",
        })
    df = pd.DataFrame(rows)
    df.drop(columns=["_o", "_s", "_l"]).to_csv(os.path.join(RES, "main_table.csv"), index=False)
    b0 = tab.loc["B0"]
    md = pd.DataFrame({
        "Mechanism": df.Mechanism,
        "% spoofed rejected (attacker outside egress)": df._o,
        "% spoofed rejected (attacker on shared egress)": df._s,
        "Legit accepted %": df._l,
        "p50 (ms)": df.p50_ms.map(f3),
        "**p95 verification latency (ms)**": df.p95_ms.map(lambda x: f"**{f3(x)}**" if not np.isnan(x) else "N/A"),
        "p99 (ms)": df.p99_ms.map(f3),
        "p95 overhead vs none (ms)": [f"+{f3(r.p95_overhead_ms)}" if not np.isnan(r.p95_overhead_ms) else "N/A" for r in df.itertuples()],
    })
    note = (f"Baseline `none` (B0): p50 {f3(b0.p50)} ms, p95 {f3(b0.p95)} ms, p99 {f3(b0.p99)} ms. "
            f"Load: open-loop {int(b0.rate)} req/s, {RUNS['duration']} s × {RUNS['n']} runs per config, server-side timing; latency = median of {runs_label()}. "
            "Rejection: 9 spoof scenarios × 100 attempts per cell; 'rejected' = protected side effect did not run.\n")
    with open(os.path.join(RES, "main_table.md"), "w") as fh:
        fh.write(md_table(md))
        fh.write("\n" + note)
    return df, md, note


def answer_en(df, tab):
    r = df.set_index("config")
    ua, ip, w2, w1 = r.loc["B1"], r.loc["B2"], r.loc["W2"], r.loc["W1"]
    return (
        f"**Answer.** Against nine spoofing scenarios (900 attempts per attacker position), the User-Agent allowlist rejected "
        f"{ua.rejected_outside_pct:.0f}% of spoofed requests and the IP allowlist rejected {ip.rejected_outside_pct:.0f}% from an outside "
        f"address but {ip.rejected_shared_pct:.0f}% from a shared egress IP. Web Bot Auth with a nonce replay cache rejected "
        f"{w1.rejected_outside_pct:.0f}% / {w1.rejected_shared_pct:.0f}% regardless of attacker position "
        f"({w2.rejected_outside_pct:.1f}% without the nonce cache, because replays passed), with 100% of legitimate signed requests accepted. "
        f"The cost is a p95 server-side verification latency of {w1.p95_ms:.3f} ms (+{w1.p95_overhead_ms:.3f} ms over no check), "
        f"versus {f3(ua.p95_ms)} ms for the UA allowlist and {f3(ip.p95_ms)} ms for the IP allowlist. "
        f"Run-to-run, the Web Bot Auth p95 ranged {tab.loc['W1', 'p95_min']:.2f}–{tab.loc['W1', 'p95_max']:.2f} ms (median p50 {tab.loc['W1', 'p50']:.3f} ms was stable); "
        f"the conclusion — about two orders of magnitude slower than UA/IP checks, yet under 1 ms — holds across all runs.\n"
    )


def main():
    os.makedirs(RES, exist_ok=True)
    per, agg, legit = correctness()
    lat, tab = latency()
    rp = repro(lat, tab)
    ld = ladder(lat)
    microbench()
    df, md, note = main_table(agg, legit, tab)
    fig1(agg); fig2(tab); fig3(); fig4(tab); fig5(ld)

    # M6: numbers in the main table must match the CSVs they came from
    a = agg.set_index(["mechanism", "attacker_pos"])
    ok = True
    for row in df.itertuples():
        mech = dict((c, m) for _, m, c in MAIN_ROWS)[row.config]
        ok &= abs(a.loc[(mech, "outside"), "pct"] - row.rejected_outside_pct) < 1e-9
        ok &= abs(tab.loc[row.config, "p95"] - float(lat[(lat.config == row.config) & lat.phase.isin(["core", "ext"])].p95_ms.median())) < 1e-12
    check("Main table numbers match correctness_raw.csv and latency_summary.csv", bool(ok))

    with open(os.path.join(RES, "summary_table_en.md"), "w") as fh:
        fh.write("# Web Bot Auth at the origin: security efficacy vs latency overhead\n\n")
        fh.write(md_table(md))
        fh.write("\n" + note + "\n" + answer_en(df, tab))
    with open(os.path.join(RES, "checks.md"), "w") as fh:
        fh.write(md_table(pd.DataFrame(CHECKS, columns=["Check", "Result", "Detail"])))
        if not rp.empty:
            fh.write(f"\nReproducibility (M7): one extra run of B1 and W1 vs the median of the {RUNS['n']} main runs.\n\n")
            fh.write(md_table(rp))
    fails = [c for c in CHECKS if c[1] == "FAIL"]
    print(f"checks: {len(CHECKS) - len(fails)} pass, {len(fails)} fail")
    for c in fails:
        print("  FAIL:", c[0], c[2])
    print(open(os.path.join(RES, "main_table.md")).read())
    if not rp.empty:
        print(rp.to_string(index=False))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
