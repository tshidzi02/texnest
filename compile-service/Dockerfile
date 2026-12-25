# Full TeX Live (pdflatex, xelatex, lualatex, latexmk, biber, bibtex + nearly every package)
# Big image (~5 GB) but it means "everything compiles", like Overleaf.
# For a smaller/faster image, swap to:  FROM texlive/texlive:latest-medium
FROM texlive/texlive:latest

RUN apt-get update \
 && apt-get install -y --no-install-recommends nodejs npm \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY latex.js server.js ./

# Don't run LaTeX as root
RUN useradd -m compiler && chown -R compiler /app && fc-cache -fs
USER compiler

# Build LuaLaTeX's font database now, not on the first compile (it takes minutes)
RUN luaotfload-tool --update --force \
 && printf '\\documentclass{article}\\usepackage{fontspec}\\begin{document}Hi\\end{document}' > /tmp/warm.tex \
 && cd /tmp && lualatex -interaction=nonstopmode warm.tex >/dev/null && xelatex -interaction=nonstopmode warm.tex >/dev/null \
 ; rm -f /tmp/warm.*

ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
