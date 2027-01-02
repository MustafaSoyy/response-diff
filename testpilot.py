"""Run QA Lab browser scenarios against a checked-out portfolio, using synthetic data."""
from functools import partial
from html import escape
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from time import perf_counter
import argparse
import json
import os
from playwright.sync_api import sync_playwright


def contract(page):
    page.fill('#left', '{"price":42}')
    page.fill('#right', '{"price":"42"}')
    page.click('#run')
    assert page.locator('#report > div').count() == 1, 'Type change not reported'
    page.fill('#right', '{"price":12}')
    page.click('#run')
    assert page.locator('#report > div').count() == 0, 'Value-only change should pass'


def invalid(page):
    page.fill('#left', '{')
    page.click('#run')
    assert page.is_disabled('#download') and page.is_disabled('#print'), 'Stale export available'


def duplicate(page):
    page.click('#csv')
    page.wait_for_selector('#key')
    page.fill('#left', 'id,name\n1,A\n1,B')
    page.click('#run')
    with page.expect_download() as download:
        page.click('#download')
    report = json.loads(download.value.path().read_text())
    assert report['flagged'] == 1, 'Duplicate not found'


def run(root, output, chrome):
    output.mkdir(parents=True, exist_ok=True)
    if not (root / 'lab/index.html').is_file():
        raise ValueError('Expected a local portfolio checkout with lab/index.html')
    results = []
    handler = partial(SimpleHTTPRequestHandler, directory=str(root))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(**({'executable_path':chrome} if chrome else {'channel':'chrome'}))
        for width in (375, 1440):
            for case in (contract, invalid, duplicate):
                page = browser.new_page(viewport=dict(width=width, height=900))
                page.set_default_timeout(5000)
                name = f'{case.__name__}-{width}'
                start = perf_counter()
                error = ''
                try:
                    page.goto(f'http://127.0.0.1:{server.server_port}/lab/')
                    case(page)
                    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'Overflow'
                except Exception as exc:
                    error = type(exc).__name__ + ' ' + str(exc)[:500]
                    page.screenshot(path=output / f'{name}.png', full_page=True)
                results.append(dict(name=name, ms=round((perf_counter()-start)*1000), error=error))
                page.close()
        server.shutdown()
        (output / 'results.json').write_text(json.dumps(results, indent=2))
        rows = ''
        for item in results:
            name, error = item['name'], escape(item['error'])
            status = f'<a href="{name}.png">FAIL</a> {error}' if error else 'PASS'
            rows += f'<tr><td>{name}</td><td>{item["ms"]} ms</td><td>{status}</td></tr>'
        count = sum(not i['error'] for i in results)
        html = f"""<!doctype html><meta charset="utf-8"><title>TestPilot</title>
        <style>body{{font:16px system-ui;color:#16344d;margin:6%}}table{{width:100%;border-collapse:collapse}}
        td,th{{text-align:left;padding:12px;border-bottom:1px solid #ccd6df;overflow-wrap:anywhere}}</style>
        <h1>TestPilot · QA Lab</h1><p>{count} of {len(results)} passed</p>
        <table><tr><th>Scenario / width</th><th>Duration</th><th>Result</th></tr>{rows}</table>"""
        (output / 'index.html').write_text(html)
        report = browser.new_page()
        report.set_content(html)
        report.pdf(path=output / 'report.pdf', format='A4')
        browser.close()
    print(f'{count}/{len(results)} passed')
    return int(count != len(results))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('portfolio', type=Path)
    parser.add_argument('--output', type=Path, default=Path('report'))
    args = parser.parse_args()
    raise SystemExit(run(args.portfolio, args.output, os.getenv('CHROME_BIN')))
