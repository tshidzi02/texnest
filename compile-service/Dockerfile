# Full TeX Live (pdflatex, xelatex, lualatex, latexmk, biber, bibtex + nearly every package)
# Big image (~5 GB) but it means "everything compiles", like Overleaf.
# For a smaller/faster image, swap to:  FROM texlive/texlive:latest-medium
FROM texlive/texlive:latest

RUN apt-get update \
 && apt-get install -y --no-install-recommends nodejs npm \
 && rm -rf /var/lib/apt/lists/*

# Extra fonts: every package listed in fonts.txt (one that Debian doesn't have is
# skipped with a message instead of breaking the build)
COPY fonts.txt /tmp/fonts.txt
RUN apt-get update \
 && export DEBIAN_FRONTEND=noninteractive \
 && for p in fontconfig $(tr -d '\r' < /tmp/fonts.txt | sed 's/#.*//'); do \
      apt-get install -y -qq --no-install-recommends "$p" >/tmp/apt.log 2>&1 \
        && echo "font package OK: $p" || echo "font package SKIPPED: $p"; \
    done \
 && rm -rf /var/lib/apt/lists/* /tmp/apt.log

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY latex.js server.js shared-fonts.js ./

# Make all fonts findable by name, and set stand-ins for Arial, Calibri etc.
COPY setup-fonts.js ./
RUN node setup-fonts.js

# Don't run LaTeX as root
RUN useradd -m compiler && chown -R compiler /app
USER compiler

# Fixed home + font cache folder, so Cloud Run finds the font database built below
ENV HOME=/home/compiler TEXMFVAR=/home/compiler/texmf-var

# A missing font should give a quick error, not a slow re-scan of every font
# (removed again below if this TeX Live version doesn't like it)
RUN printf '[db]\nupdate-live = false\n' > ~/.luaotfloadrc

# Build LuaLaTeX's font database now, not on the first compile (it takes minutes).
# Then test-compile with Arial and Liberation Sans in both engines. If that fails,
# the build stops here and your live compiler stays as it was.
RUN luaotfload-tool --update --force \
 && printf '%s\n' '\documentclass{article}\usepackage{fontspec}' \
      '\newcommand\T[1]{{\fontspec{#1}Hi \textbf{Hi} \textit{Hi} \textbf{\textit{Hi}}\par}}' \
      '\begin{document}\T{Arial}\T{Liberation Sans}\T{Times New Roman}\T{Courier New}\T{TeX Gyre Heros}\end{document}' > /tmp/warm.tex \
 && cd /tmp \
 && { lualatex -interaction=nonstopmode -halt-on-error warm.tex > /dev/null || rm -f ~/.luaotfloadrc; } \
 && for e in xelatex lualatex; do \
      $e -interaction=nonstopmode -halt-on-error warm.tex > warm.out || { tail -40 warm.out; exit 1; }; \
    done \
 && rm -f /tmp/warm.*

ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
