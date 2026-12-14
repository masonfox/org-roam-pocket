# Headless Emacs + org-roam conformance oracle. CI and local use only: it never
# ships in the production image. Elisp revisions are pinned in pins.txt.
FROM debian:trixie-slim@sha256:8aa5a7bf5a1955bddbe7d74fcdd0b91ab30e74362a8b73af672b0481b35b44a0

RUN apt-get update \
 && apt-get install -y --no-install-recommends emacs-nox git ca-certificates fd-find \
 && rm -rf /var/lib/apt/lists/*

COPY pins.txt fetch.sh /opt/
RUN sh /opt/fetch.sh /opt/elisp /opt/pins.txt

COPY sidecar.el /opt/sidecar.el
# fake org-version.el like Doom's straight recipe, then byte-compile everything
# (log to a file, not a pipe, so a failing Emacs fails the build; the full log
# is printed on failure, its tail on success)
RUN cd /opt/elisp/org-mode/lisp \
 && v=$(sed -n 's/^;; Version: \([^ -]*\).*/\1/p' org.el | head -1) \
 && sha=$(awk '$1 == "emacs-straight/org-mode" { print substr($2, 1, 7) }' /opt/pins.txt) \
 && printf '(defun org-release () "%s")\n(defun org-git-version (&rest _) "%s-??-%s")\n(provide (quote org-version))\n' "$v" "$v" "$sha" > org-version.el \
 && touch org-loaddefs.el \
 && { SIDECAR_COMPILE=1 emacs --batch -Q -l /opt/sidecar.el > /tmp/compile.log 2>&1; \
      status=$?; if [ $status -ne 0 ]; then cat /tmp/compile.log; else tail -3 /tmp/compile.log; fi; \
      rm -f /tmp/compile.log; exit $status; }

WORKDIR /work
ENTRYPOINT ["emacs", "--batch", "-Q", "-l", "/opt/sidecar.el", "-f", "sidecar-main"]
