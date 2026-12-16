;;; sidecar.el --- headless org-roam indexer (conformance oracle)  -*- lexical-binding: t; -*-
;;
;; Only the indexing-relevant parts of the maintainer's Doom config are reproduced here
;; (emacs-config/config.el org-roam section + Doom's lang/org defaults that
;; change what org-roam writes).  Nothing UI / capture / git related.
;;
;; Env:
;;   NOTES_SRC  read-only notes mount        (default /notes)
;;   NOTES_DIR  working copy we index        (default /work/notes; copied from NOTES_SRC)
;;   DB         output org-roam.db           (default /out/emacs.db)
;;   MODE       full | incremental           (default full: force rebuild, then a warm re-sync)
;;   TIMING     timing json output           (default /out/emacs-timing.json)
;;   SIDECAR_COMPILE=1  byte-compile packages (image build step) and exit

(defconst sidecar-t0 (current-time))
(defconst sidecar-elisp "/opt/elisp/")

(dolist (d '("compat" "dash" "cond-let" "llama" "transient/lisp" "emacsql" "magit/lisp"
             "org-mode/lisp" "org-roam"))
  (push (expand-file-name d sidecar-elisp) load-path))

(when (getenv "SIDECAR_COMPILE")
  (setq byte-compile-warnings nil)
  ;; `byte-compile-file' returns nil when a file fails; the directory walk only
  ;; logs it, so record failures and exit nonzero (fails the image build).
  (let ((failed 0))
    (advice-add 'byte-compile-file :around
                (lambda (compile &rest args)
                  (let ((ok (apply compile args)))
                    (unless ok (setq failed (1+ failed)))
                    ok)))
    (dolist (d '("compat" "dash" "cond-let" "llama" "transient/lisp" "emacsql" "org-mode/lisp" "org-roam"))
      (byte-recompile-directory (expand-file-name d sidecar-elisp) 0 t))
    (byte-compile-file (expand-file-name "magit/lisp/magit-section.el" sidecar-elisp))
    (if (> failed 0)
        (progn (message "sidecar: %d file(s) failed to compile" failed) (kill-emacs 1))
      (message "sidecar: compiled")
      (kill-emacs 0))))

(defun sidecar-env (k default) (let ((v (getenv k))) (if (and v (> (length v) 0)) v default)))

(defvar sidecar-notes-src (sidecar-env "NOTES_SRC" "/notes"))
(defvar sidecar-notes (file-name-as-directory (sidecar-env "NOTES_DIR" "/work/notes")))
(defvar sidecar-db (sidecar-env "DB" "/out/emacs.db"))
(defvar sidecar-mode (sidecar-env "MODE" "full"))
(defvar sidecar-timing (sidecar-env "TIMING" "/out/emacs-timing.json"))

;;; ---- settings that must exist before org / org-roam load ------------------
;; config.el: (setq org-directory "~/notes")
(setq org-directory sidecar-notes)
;; Doom lang/org: org-attach-id-dir = <org-directory>/.attach/ ; org-roam's
;; exclude-regexp default is (list org-attach-id-dir) captured at load time.
(setq org-attach-id-dir (expand-file-name ".attach/" org-directory))
;; Doom: org-id-locations-file in org-directory -- keep it out of the notes copy.
(setq org-id-locations-file "/tmp/.orgids"
      org-id-track-globally t)
(setq org-modules nil)                   ; Doom: all org modules opt-in

(require 'org)
(require 'org-attach)
(require 'org-id)

;;; ---- Doom lang/org defaults that affect what lands in the db --------------
(setq org-todo-keywords
      '((sequence "TODO(t)" "PROJ(p)" "LOOP(r)" "STRT(s)" "WAIT(w)" "HOLD(h)" "IDEA(i)"
                  "|" "DONE(d)" "KILL(k)")
        (sequence "[ ](T)" "[-](S)" "[?](W)" "|" "[X](D)")
        (sequence "|" "OKAY(o)" "YES(y)" "NO(n)")))
(add-to-list 'org-tags-exclude-from-inheritance "crypt")
(dolist (abbrev '(("github"     . "https://github.com/")
                  ("youtube"    . "https://youtube.com/watch?v=%s")
                  ("google"     . "https://google.com/search?q=%s")
                  ("gimages"    . "https://google.com/images?q=%s")
                  ("gmap"       . "https://maps.google.com/maps?q=%s")
                  ("kagi"       . "https://kagi.com/search?q=%s")
                  ("duckduckgo" . "https://duckduckgo.com/?q=%s")
                  ("wikipedia"  . "https://en.wikipedia.org/wiki/%s")
                  ("wolfram"    . "https://wolframalpha.com/input/?i=%s")))
  (add-to-list 'org-link-abbrev-alist abbrev))
(org-link-set-parameters "info")         ; Doom registers ol-info lazily
(org-link-set-parameters "data")         ; Doom image-data preview link

;;; ---- org-roam (config.el "ORG-ROAM CONFIGURATION") ------------------------
(require 'org-roam)
(setq org-roam-directory sidecar-notes
      org-roam-dailies-directory "journal/"
      org-roam-db-location sidecar-db
      ;; Doom: prefer fd; sidecar image ships fd-find (`fdfind`) and find
      org-roam-list-files-commands '(fd fdfind rg find)
      org-roam-file-exclude-regexp (list org-attach-id-dir))
;; config.el also sets `org-roam-database-connector' 'sqlite: obsolete in 2.3;
;; emacsql 4.x picks Emacs' built-in sqlite automatically.

(defconst sidecar-loaded (current-time))

(defun sidecar--ms (a b) (round (* 1000 (float-time (time-subtract b a)))))

(defun sidecar--copy-notes ()
  (when (file-directory-p sidecar-notes) (delete-directory sidecar-notes t))
  (make-directory (file-name-directory (directory-file-name sidecar-notes)) t)
  (copy-directory sidecar-notes-src sidecar-notes nil t t))

(defun sidecar-main ()
  (let* ((t-copy0 (current-time))
         (_ (when (and (not (equal (getenv "NOTES_DIR") ""))
                       (not (equal (expand-file-name sidecar-notes-src)
                                   (expand-file-name sidecar-notes))))
              (sidecar--copy-notes)))
         (t-copy1 (current-time))
         (files (length (org-roam-list-files)))
         timing)
    (make-directory (file-name-directory sidecar-db) t)
    (let ((inhibit-message t))
      (if (equal sidecar-mode "incremental")
          (let ((a (current-time)))
            (org-roam-db-sync)
            (push (cons "incremental_sync_ms" (sidecar--ms a (current-time))) timing))
        (let ((a (current-time)))
          (org-roam-db-sync t)
          (push (cons "full_sync_ms" (sidecar--ms a (current-time))) timing))
        (let ((a (current-time)))
          (org-roam-db-sync)
          (push (cons "warm_resync_ms" (sidecar--ms a (current-time))) timing))))
    (org-roam-db--close-all)
    (push (cons "files" files) timing)
    (push (cons "nodes" (caar (org-roam-db-query [:select (funcall count *) :from nodes]))) timing)
    (push (cons "links" (caar (org-roam-db-query [:select (funcall count *) :from links]))) timing)
    (org-roam-db--close-all)
    (push (cons "copy_notes_ms" (sidecar--ms t-copy0 t-copy1)) timing)
    (push (cons "startup_load_ms" (sidecar--ms sidecar-t0 sidecar-loaded)) timing)
    (push (cons "process_total_ms" (sidecar--ms sidecar-t0 (current-time))) timing)
    (push (cons "mode" sidecar-mode) timing)
    (push (cons "emacs" emacs-version) timing)
    (push (cons "org" (org-version)) timing)
    (push (cons "org_roam" (if (fboundp 'org-roam-version) (ignore-errors (org-roam-version)) "")) timing)
    (push (cons "sqlite_builtin" (if (and (fboundp 'sqlite-available-p) (sqlite-available-p)) t :json-false)) timing)
    (let ((json (json-encode (nreverse timing))))
      (with-temp-file sidecar-timing (insert json "\n"))
      (princ (concat json "\n")))))

;;; ---- file slugs (batch 8, note creation) ----------------------------------
;; Entry point: emacs --batch -Q -l /opt/sidecar.el -f sidecar-slug
;;   SLUG_IN   JSON array of titles      (default /in/titles.json)
;;   SLUG_OUT  JSON array of their slugs (default /out/slugs.json)
;; Each slug is org-roam's own `org-roam-node-slug' of a node with that title,
;; the `${slug}' the capture templates put in the file name.
(defun sidecar-slug ()
  (let* ((in (sidecar-env "SLUG_IN" "/in/titles.json"))
         (out (sidecar-env "SLUG_OUT" "/out/slugs.json"))
         (titles (with-temp-buffer
                   (let ((coding-system-for-read 'utf-8)) (insert-file-contents in))
                   (json-parse-buffer :array-type 'list)))
         (slugs (mapcar (lambda (title) (org-roam-node-slug (org-roam-node-create :title title)))
                        titles)))
    (let ((coding-system-for-write 'utf-8))
      (with-temp-file out (insert (json-serialize (vconcat slugs)) "\n")))))

;;; sidecar.el ends here
