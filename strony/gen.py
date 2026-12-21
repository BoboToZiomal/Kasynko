"""Składa strony z treścią Diabełskiego Kasyna (docs/*.html, docs/poradniki/) z fragmentów w ./pages.
Pierwsza linia fragmentu to nagłówek JSON. Uruchom: python3 strony/gen.py"""
import json, os, glob, html, re

HERE = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.join(HERE, '..', 'docs')
SITE = 'https://diabelskiekasyno.online/'
LOGO = '''<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M8.5 13 C5 8 5.5 3.5 7.5 1.5 C8 6 10 8.5 13.5 9.5z" fill="#ff3b55"/><path d="M31.5 13 C35 8 34.5 3.5 32.5 1.5 C32 6 30 8.5 26.5 9.5z" fill="#ff3b55"/><circle cx="20" cy="22" r="16.5" fill="#d1153a"/><circle cx="20" cy="22" r="16.5" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="4.6 4"/><circle cx="20" cy="22" r="10.5" fill="#140d1e"/><path d="M20 15.5v13M15.6 16.5v3.2a4.4 4.4 0 0 0 8.8 0v-3.2M15.6 16.5l-1 1.4M24.4 16.5l1 1.4M20 15.5l-1 1.4M20 15.5l1 1.4" stroke="#f6c544" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'''

WINE, FELT, GOLD, VIOL = ('#e0213f', '#7c0f2c', '#2a0d16'), ('#1fbf75', '#0b6b45', '#0a2a1c'), ('#f6c544', '#b45309', '#3a1a06'), ('#a855f7', '#6b21a8', '#200a3c')
G = lambda a, b, c: f'radial-gradient(circle at 78% 45%, {a} 0%, {b} 36%, {c} 66%, #140b0f 100%)'
# baner każdej strony: (duży napis, tło, trasa gry, tekst przycisku, tag)
HERO = {
    'poradniki/index.html': ('21<br>35:1', G(*WINE), '', 'Zagraj za darmo', '#PORADNIKI'),
    'poradniki/ruletka.html': ('35:1', G(*WINE), 'roulette', 'Zagraj w ruletkę', '#RULETKA'),
    'poradniki/blackjack.html': ('21', G(*FELT), 'blackjack', 'Usiądź przy stole', '#BLACKJACK'),
    'poradniki/poker-texas-holdem.html': ('A♠ K♠', G(*FELT), 'spin', 'Zagraj w Poker Spin', '#POKER'),
    'poradniki/kosci.html': ('99/x', G(*VIOL), 'dice', 'Rzuć kośćmi', '#KOŚCI'),
    'poradniki/piekielny-wyscig.html': ('1-2', G('#ff7a1a', '#b5122e', '#2a0a0a'), 'race', 'Zagraj w Piekielny Wyścig', '#WYŚCIG'),
    'poradniki/crash.html': ('×2,00', G(*VIOL), 'crash', 'Zagraj w Crash', '#CRASH'),
    'poradniki/miny-i-wieza.html': ('5×5', G(*VIOL), 'mines', 'Zagraj w Miny', '#MINY · WIEŻA'),
    'poradniki/plinko.html': ('C(n,k)', G(*VIOL), 'plinko', 'Zagraj w Plinko', '#PLINKO'),
    'poradniki/automaty-rtp.html': ('96%', G(*GOLD), 'slots', 'Zakręć automatem', '#AUTOMATY'),
    'poradniki/matematyka-gier.html': ('EV', G(*GOLD), '', 'Zagraj za darmo', '#MATEMATYKA'),
    'gry.html': ('ŻK', G(*WINE), '', 'Zagraj za darmo', '#GRY'),
    'uczciwosc.html': ('SHA<br>256', G(*FELT), 'fair', 'Sprawdź losowanie', '#UCZCIWOŚĆ'),
    'o-kasynie.html': ('ŻK', G(*WINE), '', 'Zagraj za darmo', '#O KASYNIE'),
    'odpowiedzialna-gra.html': ('18+', G(*GOLD), '', 'Wróć do kasyna', '#GRAJ Z GŁOWĄ'),
    'prywatnosc.html': ('RODO', G(*WINE), '', 'Wróć do kasyna', '#PRYWATNOŚĆ'),
    'regulamin.html': ('§', G(*WINE), '', 'Wróć do kasyna', '#REGULAMIN'),
}

DATE = '2026-12-08'

NAV = [('poradniki/', 'Poradniki'), ('gry.html', 'Gry'), ('uczciwosc.html', 'Uczciwość'), ('o-kasynie.html', 'O kasynie')]
FOOT = [('o-kasynie.html', 'O kasynie'), ('gry.html', 'Gry w kasynie'), ('poradniki/', 'Poradniki'), ('uczciwosc.html', 'Uczciwość losowań'),
        ('odpowiedzialna-gra.html', 'Odpowiedzialna gra'), ('regulamin.html', 'Regulamin'), ('prywatnosc.html', 'Polityka prywatności')]

TPL = """<!doctype html>
<html lang="pl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title}</title>
  <meta name="description" content="{desc}">
  <link rel="canonical" href="{canon}">
  <meta name="theme-color" content="#140b0f">
  <meta name="google-adsense-account" content="ca-pub-5399189990508356">
  <meta property="og:type" content="article">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{desc}">
  <meta property="og:url" content="{canon}">
  <meta property="og:locale" content="pl_PL">
  <meta property="og:image" content="https://diabelskiekasyno.online/og-image.jpg">
  <meta property="og:image:type" content="image/jpeg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="Diabełskie Kasyno – ruletka 3D z diabełkiem i logo kasyna">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{title}">
  <meta name="twitter:description" content="{desc}">
  <meta name="twitter:image" content="https://diabelskiekasyno.online/og-image.jpg">
  <meta name="twitter:image:alt" content="Diabełskie Kasyno – ruletka 3D z diabełkiem i logo kasyna">
  <meta property="og:site_name" content="Diabełskie Kasyno">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Anton&family=Rubik:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="{root}css/static.css?v=4">
</head>
<body>
<header class="st-top"><div class="in">
  <a class="st-logo" href="{home}">{logo}<span class="logo-text">Diabełskie <span>Kasyno</span></span></a>
  <nav>{nav}<a class="cta" href="{home}">Zagraj za darmo</a></nav>
</div></header>
<main>
  <div class="crumbs">{crumbs}</div>
{hero}
  <article>
{body}
  </article>
{related}
</main>
<footer class="st-foot"><div class="in">
  <nav>{foot}</nav>
  <div><b>Diabełskie Kasyno</b> to darmowa gra towarzyska na wirtualne żetony kalcyjne (ŻK). Żetonów nie można kupić ani wymienić na pieniądze – nie ma tu
    zakładów na prawdziwe pieniądze ani nagród rzeczowych. Serwis jest przeznaczony wyłącznie dla osób pełnoletnich (18+). Grając, graj dla zabawy i z umiarem.</div>
</div></footer>
</body>
</html>
"""


def page(meta, body):
    path = meta['path']
    root = '../' * path.count('/')
    home = root or './'
    canon = SITE + (path[:-10] if path.endswith('index.html') else path)
    link = lambda href, txt, cls='': f'<a href="{root + href or home}"{f" class={chr(34)}{cls}{chr(34)}" if cls else ""}>{txt}</a>'
    cur = path.split('/')[0] + ('/' if '/' in path else '')
    nav = ''.join(link(h, t, 'on' if h == cur or h == path else '') for h, t in NAV)
    foot = ''.join(link(h, t) for h, t in FOOT)
    crumbs = [link('', 'Diabełskie Kasyno')]
    if path.startswith('poradniki/') and path != 'poradniki/index.html':
        crumbs.append(link('poradniki/', 'Poradniki'))
    crumbs.append(html.escape(meta.get('crumb', meta['h'])))
    body = body.replace('href="{root}"', f'href="{home}"').replace('{root}', root)
    hero = ''
    if path in HERO:
        big, bg, game, cta, tag = HERO[path]
        h1 = re.search(r'\s*<h1>(.*?)</h1>\n?', body, re.S)
        mt = re.search(r'\s*<p class="meta">(.*?)</p>\n?', body, re.S)
        body = body.replace(h1.group(0), '\n', 1)
        if mt:
            body = body.replace(mt.group(0), '\n', 1)
        href = home + ('#/' + game if game else '')
        hero = (f'  <section class="st-hero" style="--hero-bg:{bg}"><div class="art"><div class="big">{big}</div></div>'
                f'<div class="txt"><div class="tag">{tag}</div><h1>{h1.group(1)}</h1>'
                + (f'<p class="hmeta">{mt.group(1)}</p>' if mt else '') +
                f'<a class="btn" href="{href}">{cta}</a></div></section>')
    def card(m):
        href = m.group(1)
        key = os.path.normpath(os.path.join(os.path.dirname(path), href)).replace(os.sep, '/')
        key = key + '/index.html' if key == 'poradniki' else key
        if key not in HERO:
            return m.group(0)
        return f'<a href="{href}" style="--hero-bg:{HERO[key][1]}"><i>{HERO[key][0]}</i><b>'
    body = re.sub(r'<a href="([^"]+)"><b>', card, body)
    rel = meta.get('related', [])
    related = ''
    if rel:
        cards = ''.join(f'<a href="{root}{h}"><b>{t}</b><span>{d}</span></a>' for h, t, d in rel)
        cards = re.sub(r'<a href="([^"]+)"><b>', card, cards)
        related = f'  <section class="related"><h2>Czytaj dalej</h2><div class="cards">{cards}</div></section>'
    return TPL.format(logo=LOGO, hero=hero, title=html.escape(meta['title']), desc=html.escape(meta['desc']), canon=canon, root=root, home=home, nav=nav, foot=foot,
                      crumbs=' › '.join(crumbs), body=body, related=related)


def main():
    urls = [SITE]
    for f in sorted(glob.glob(os.path.join(HERE, 'pages', '*.html'))):
        first, body = open(f, encoding='utf-8').read().split('\n', 1)
        meta = json.loads(first)
        out = os.path.join(DOCS, meta['path'])
        os.makedirs(os.path.dirname(out), exist_ok=True)
        open(out, 'w', encoding='utf-8').write(page(meta, body.rstrip()))
        p = meta['path']
        urls.append(SITE + (p[:-10] if p.endswith('index.html') else p))
        print('ok', p, len(body.split()), 'słów')
    sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    sm += ''.join(f'  <url><loc>{u}</loc><lastmod>{DATE}</lastmod></url>\n' for u in urls) + '</urlset>\n'
    open(os.path.join(DOCS, 'sitemap.xml'), 'w').write(sm)
    open(os.path.join(DOCS, 'robots.txt'), 'w').write(f'User-agent: *\nAllow: /\n\nSitemap: {SITE}sitemap.xml\n')


main()
