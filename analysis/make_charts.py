"""Builds every chart in the report and slides from results.json and clone_sim.json."""
import json, os, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'figs')
os.makedirs(OUT, exist_ok=True)
R = json.load(open(os.path.join(ROOT, 'results.json')))
SIM = json.load(open(os.path.join(ROOT, 'analysis', 'clone_sim.json')))

BLUE, ORANGE, AQUA, VIOLET = '#257de0', '#f47230', '#00b894', '#6a4ce2'
INK, MUTE, GRID = '#191919', '#666666', '#e6e6e6'
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 9, 'axes.edgecolor': MUTE, 'axes.labelcolor': INK,
    'xtick.color': MUTE, 'ytick.color': MUTE, 'axes.spines.top': False, 'axes.spines.right': False,
    'axes.grid': True, 'grid.color': GRID, 'grid.linewidth': 0.6, 'axes.axisbelow': True, 'legend.frameon': False,
    'axes.titlesize': 10, 'axes.titleweight': 'bold', 'axes.titlelocation': 'left', 'lines.linewidth': 2})
kfmt = FuncFormatter(lambda v, _: f'{v/1000:.0f}k' if v >= 1000 else f'{v:.0f}')

def save(fig, name):
    fig.savefig(os.path.join(OUT, name + '.pdf'), bbox_inches='tight')
    fig.savefig(os.path.join(OUT, name + '.png'), dpi=220, bbox_inches='tight')
    plt.close(fig)

# 1. batch gas per item ------------------------------------------------------
b = R['batch']
n = [x['n'] for x in b]; v1 = [x['v1'] for x in b]; v2 = [x['v2per'] for x in b]
fig, ax = plt.subplots(figsize=(3.5, 2.4))
ax.plot(n, v1, color=ORANGE, marker='o', ms=4); ax.plot(n, v2, color=BLUE, marker='o', ms=4)
ax.set_xscale('log'); ax.set_xticks(n); ax.set_xticklabels(n); ax.minorticks_off(); ax.yaxis.set_major_formatter(kfmt)
ax.set_xlabel('Items registered in one transaction'); ax.set_ylabel('Gas per item'); ax.set_ylim(0, 230000)
ax.text(200, v1[-1] + 9000, 'v1: one tx per item', color=INK, ha='right', fontsize=8)
ax.text(200, v2[-1] - 22000, f'v2 batch: {v2[-1]/1000:.1f}k (−{100*(1-v2[-1]/v1[-1]):.0f}%)', color=INK, ha='right', fontsize=8)
ax.text(1.1, v2[0], 'model + 1 item', color=MUTE, fontsize=7, va='center')
save(fig, 'fig_batch_gas')

# 2. clone simulation: two panels, same y scale -------------------------------
p = SIM['p']
series = [('v2', 'v2 (this work)', BLUE, '-'), ('v1_open', 'v1 open claim (= v2 if inside code copied)', ORANGE, '-'),
          ('v2_nolog', 'v2 without failed-claim record', VIOLET, '--'), ('verify', 'Centralized / verify-only', AQUA, '-')]
fig, axs = plt.subplots(1, 2, figsize=(7.1, 2.5), sharey=True)
for key, lab, col, ls in series:
    axs[0].plot(p, [100 * v for v in SIM[key]['fake_warned']], color=col, ls=ls, label=lab)
    axs[1].plot(p, [100 * v for v in SIM[key]['genuine_locked']], color=col, ls=ls)
axs[0].set_title('Fake buyers warned  (higher is better)', fontsize=9)
axs[1].set_title('Genuine buyers locked out  (lower is better)', fontsize=9)
axs[1].text(0.55, 6, 'v2, v2 without record and\ncentralized: 0% at every p', fontsize=7.5, color=INK, ha='center')
for a in axs: a.set_xlabel('Share of buyers who try to claim (p)'); a.set_ylim(-3, 103); a.set_xlim(0, 1)
axs[0].set_ylabel('% of buyers')
fig.legend(loc='lower center', ncol=2, fontsize=7.5, handlelength=2.4, bbox_to_anchor=(0.5, -0.27))
save(fig, 'fig_clone_sim')

# 3. K sweep -------------------------------------------------------------------
ks = SIM['K_sweep']
fig, ax = plt.subplots(figsize=(3.5, 2.3))
for key, lab, col, ls in [('v2', 'v2', BLUE, '-'), ('v1_open', 'v1', ORANGE, '-'), ('v2_nolog', 'v2, no record', VIOLET, '--')]:
    ax.plot(ks['K'], [100 * v for v in ks[key]], color=col, ls=ls, marker='o', ms=3.5, label=lab)
ax.set_xscale('log'); ax.set_xticks(ks['K']); ax.set_xticklabels(ks['K']); ax.minorticks_off()
ax.set_xlabel('Number of fake copies of one QR code (K)'); ax.set_ylabel('% of fake buyers warned'); ax.set_ylim(0, 100)
ax.legend(loc='upper left', fontsize=7)
save(fig, 'fig_clone_k')

# 4. scale: gas flat, latency flat (small multiples) -------------------------
sc = R['scale']; N = [x['N'] for x in sc]
fig, axs = plt.subplots(1, 2, figsize=(7.1, 2.2))
axs[0].plot(N, [x['add'] for x in sc], color=BLUE, marker='o', ms=4, label='Add 1 item')
axs[0].plot(N, [x['claim'] for x in sc], color=ORANGE, marker='o', ms=4, label='Claim')
axs[0].set_ylim(0, 100000); axs[0].yaxis.set_major_formatter(kfmt); axs[0].set_ylabel('Gas'); axs[0].legend(fontsize=7, loc='lower right')
axs[0].set_title('Gas does not grow with registry size', fontsize=9)
axs[1].plot(N, [x['med'] for x in sc], color=BLUE, marker='o', ms=4, label='median')
axs[1].plot(N, [x['p95'] for x in sc], color=BLUE, marker='o', ms=4, ls='--', label='95th percentile')
axs[1].set_ylim(0, 40); axs[1].set_ylabel('Verify time (ms, local node)'); axs[1].legend(fontsize=7, loc='lower right')
axs[1].set_title('Neither does verification time', fontsize=9)
for a in axs: a.set_xscale('log'); a.set_xticks(N); a.set_xticklabels([f'{v//1000}k' if v >= 1000 else str(v) for v in N]); a.minorticks_off(); a.set_xlabel('Items already registered')
save(fig, 'fig_scale')

# 5. latency centralized vs chain ---------------------------------------------
L = R['latency']
fig, ax = plt.subplots(figsize=(3.5, 1.9))
bp = ax.boxplot([L['central']['all'], L['chain']['all']], orientation='horizontal', widths=0.5, patch_artist=True, showfliers=False,
                medianprops=dict(color=INK, lw=1.5))
for patch, col in zip(bp['boxes'], [AQUA, BLUE]): patch.set_facecolor(col); patch.set_alpha(0.85); patch.set_edgecolor(col)
ax.set_yticks([1, 2]); ax.set_yticklabels(['Centralized\nserver', 'Ethereum node\n(eth_call)'])
ax.set_xlabel('Verification time on the same machine (ms)')
ax.text(L['central']['med'] + 1, 1, f"median {L['central']['med']:.2f} ms", va='center', fontsize=8, color=INK)
ax.text(L['chain']['p95'] + 1, 2, f"median {L['chain']['med']:.1f} ms", va='center', fontsize=8, color=INK)
ax.set_xlim(0, max(L['chain']['p95'] * 1.35, 40))
save(fig, 'fig_latency')

# 6. gas per operation v1 vs v2 ------------------------------------------------
g = R['gas']
ops = [('Register 1 product (model + item)', 'Register 1\nproduct'), ('Add 1 item to an existing model', 'Add 1 item\n(batch)'),
       ('Claim, first-time claimer', 'Claim'), ('Verify genuine (read-only, free)', 'Verify\n(free)')]
fig, ax = plt.subplots(figsize=(3.5, 2.4))
xs = range(len(ops)); w = 0.36
v1v = [g[k][0] if isinstance(g[k][0], (int, float)) else 0 for k, _ in ops]; v2v = [g[k][1] for k, _ in ops]
ax.bar([x - w/2 - 0.01 for x in xs], v1v, w, color=ORANGE, label='v1')
ax.bar([x + w/2 + 0.01 for x in xs], v2v, w, color=BLUE, label='v2')
for x, a, c in zip(xs, v1v, v2v):
    if a: ax.text(x - w/2, a + 3000, f'{a/1000:.0f}k', ha='center', fontsize=6.5, color=INK)
    else: ax.text(x - w/2, 3000, 'n/a', ha='center', fontsize=6.5, color=MUTE)
    ax.text(x + w/2, c + 3000, f'{c/1000:.0f}k', ha='center', fontsize=6.5, color=INK)
ax.set_xticks(list(xs)); ax.set_xticklabels([l for _, l in ops], fontsize=7.5); ax.yaxis.set_major_formatter(kfmt)
ax.set_ylabel('Gas'); ax.legend(fontsize=7, loc='upper right'); ax.set_ylim(0, 210000)
save(fig, 'fig_gas_ops')

# 7. name length -------------------------------------------------------------
nl = R['namelen']
fig, ax = plt.subplots(figsize=(3.5, 2.1))
ax.step([x['L'] for x in nl], [x['gas'] for x in nl], where='post', color=BLUE)
ax.plot([x['L'] for x in nl], [x['gas'] for x in nl], 'o', color=BLUE, ms=4)
ax.axvline(31.5, color=MUTE, lw=0.8, ls=':'); ax.text(33, 168000, 'from 32 bytes the name\nneeds extra storage slots', ha='left', fontsize=7, color=MUTE)
ax.set_xlabel('Product name length (bytes, max 64)'); ax.set_ylabel('Register gas'); ax.yaxis.set_major_formatter(kfmt)
ax.set_ylim(160000, 240000)
save(fig, 'fig_namelen')
print('charts written to', OUT)
