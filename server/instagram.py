"""Legge didascalia e immagine di un post pubblico Instagram (o di una pagina web qualsiasi)."""
import html
import json
import re

import httpx

UA = (
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
)
SHORTCODE_RE = re.compile(r"instagram\.com/(?:[\w.]+/)?(?:p|reel|reels|tv)/([\w-]+)")
URL_RE = re.compile(r"https?://\S+")


class FetchError(Exception):
    pass


def find_url(text: str) -> str | None:
    m = URL_RE.search(text or "")
    return m.group(0).rstrip(").,") if m else None


def _meta(page: str, prop: str) -> str | None:
    m = re.search(
        rf'<meta[^>]+(?:property|name)="{re.escape(prop)}"[^>]+content="([^"]*)"', page
    ) or re.search(
        rf'<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="{re.escape(prop)}"', page
    )
    return html.unescape(m.group(1)) if m else None


def _strip_tags(fragment: str) -> str:
    fragment = re.sub(r"<br\s*/?>", "\n", fragment, flags=re.I)
    fragment = re.sub(r"<[^>]+>", "", fragment)
    return html.unescape(fragment).strip()


async def _get(client: httpx.AsyncClient, url: str) -> str:
    r = await client.get(url)
    if r.status_code >= 400:
        raise FetchError(f"HTTP {r.status_code} da {url}")
    return r.text


async def fetch_instagram(url: str) -> dict:
    m = SHORTCODE_RE.search(url)
    if not m:
        raise FetchError("Link Instagram non riconosciuto")
    code = m.group(1)
    caption, image, author = None, None, None

    async with httpx.AsyncClient(
        headers={"User-Agent": UA, "Accept-Language": "it-IT,it;q=0.9,en;q=0.8"},
        follow_redirects=True,
        timeout=15,
    ) as client:
        # 1) pagina "embed" pubblica: di solito contiene la didascalia completa
        try:
            page = await _get(client, f"https://www.instagram.com/p/{code}/embed/captioned/")
            cm = re.search(r'<div class="Caption">(.*?)<div class="CaptionComments">', page, re.S)
            if cm:
                cap = re.sub(r'<a class="CaptionUsername"[^>]*>.*?</a>', "", cm.group(1), flags=re.S)
                caption = _strip_tags(cap)
            else:
                # alcune versioni mettono i dati in un JSON dentro lo script
                jm = re.search(r'\\"caption\\":\{[^}]*?\\"text\\":\\"(.*?)\\"', page)
                if jm:
                    caption = json.loads('"' + jm.group(1).replace('\\\\', '\\') + '"')
            im = re.search(r'<img class="EmbeddedMediaImage"[^>]+src="([^"]+)"', page)
            if im:
                image = html.unescape(im.group(1))
            am = re.search(r'<span class="UsernameText">([^<]+)</span>', page)
            if am:
                author = am.group(1)
        except (httpx.HTTPError, FetchError):
            pass

        # 2) fallback: meta tag della pagina del post (didascalia spesso troncata)
        if not caption or not image:
            try:
                page = await _get(client, f"https://www.instagram.com/p/{code}/")
                desc = _meta(page, "og:description") or _meta(page, "description")
                if desc and not caption:
                    # formato tipico: '123 likes, 4 comments - autore on date: "testo"'
                    dm = re.search(r':\s*"(.*)"\s*\.?$', desc, re.S)
                    caption = dm.group(1) if dm else desc
                image = image or _meta(page, "og:image")
            except (httpx.HTTPError, FetchError):
                pass

    if not caption:
        raise FetchError(
            "Non riesco a leggere la didascalia del post (forse è privato o Instagram ha bloccato la richiesta)."
        )
    return {"text": caption, "image": image, "author": author, "source_url": f"https://www.instagram.com/p/{code}/"}


async def fetch_generic(url: str) -> dict:
    async with httpx.AsyncClient(headers={"User-Agent": UA}, follow_redirects=True, timeout=15) as client:
        try:
            page = await _get(client, url)
        except httpx.HTTPError as e:
            raise FetchError(str(e)) from e
    # ricette con schema.org JSON-LD: passiamo quello, è il più preciso
    for block in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', page, re.S):
        if '"Recipe"' in block:
            return {"text": block[:30000], "image": _meta(page, "og:image"), "author": None, "source_url": url}
    body = re.sub(r"<(script|style|nav|footer|header)[^>]*>.*?</\1>", " ", page, flags=re.S | re.I)
    text = re.sub(r"\s+", " ", _strip_tags(body))
    return {"text": text[:30000], "image": _meta(page, "og:image"), "author": None, "source_url": url}


async def fetch_source(url: str) -> dict:
    if "instagram.com" in url:
        return await fetch_instagram(url)
    return await fetch_generic(url)
