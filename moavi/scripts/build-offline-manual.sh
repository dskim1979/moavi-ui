#!/bin/bash
# 오프라인 매뉴얼을 화면 이미지에 들어갈 자리(frontend/public/manual)에 만듦 — GitHub Actions 가 이미지를 만들기 전에 부름
#  필요한 것: pip install mkdocs-material==9.5.49 mkdocs-glightbox==0.4.0
#  저장소에는 온라인 매뉴얼로 보내는 안내 쪽(index.html)만 있고, 여기서 만든 것이 그 자리를 덮음
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="${1:-frontend/public/manual}"
mkdocs build -q -f mkdocs.offline.yml --site-dir "$(realpath -m "$OUT")"
rm -f "$OUT"/sitemap.xml* "$OUT"/404.html
# 바깥 주소에서 받아 오는 스크립트·스타일·그림·글꼴이 있으면 격리망에서 깨지므로 멈춤
if grep -rnoE '<(script|img|iframe)[^>]+src="?https?://[^" >]+|<link[^>]+rel="?(stylesheet|preconnect|icon)"?[^>]*href="?https?://[^" >]+|<link[^>]+href="?https?://[^" >]+"?[^>]*rel="?(stylesheet|preconnect|icon)' "$OUT" --include='*.html' | head -5 | grep .; then
  echo "!! 매뉴얼에 바깥에서 받아 오는 파일이 있습니다"; exit 1
fi
# 저장소 주소가 들어가면 화면이 api.github.com 에 물으러 나감
if grep -rq 'data-md-component="source"' "$OUT" --include='*.html'; then echo "!! 매뉴얼이 GitHub 에 정보를 물으러 나갑니다 (repo_url)"; exit 1; fi
[ -s "$OUT/index.html" ] && [ -s "$OUT/manual/install.html" ] && [ -s "$OUT/search/search_index.json" ]
echo "오프라인 매뉴얼: $(find "$OUT" -name '*.html' | wc -l)쪽, $(du -sh "$OUT" | cut -f1)"
