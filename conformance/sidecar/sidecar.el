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

;; Org 9.8 batch quirk: org-element must be loaded before org in some paths.
(require 'org-element)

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
;; org-todo's repeater shifting (org-auto-repeat-maybe) needs org-clock loaded.
(require 'org-clock)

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

;;; ---- tasks (batch 7, task conformance) ------------------------------------
;; Entry points:
;;   emacs --batch -Q -l /opt/sidecar.el -f sidecar-tasks
;;   emacs --batch -Q -l /opt/sidecar.el -f sidecar-complete
;;
;;   NOTES_SRC    notes to read, read-only mount   (default /notes)
;;   OUT          sidecar-tasks's JSON dump         (default /out/tasks.json)
;;   COMPLETE_DIR sidecar-complete's input files    (default NOTES_SRC/completion)
;;   OUT_DIR      sidecar-complete's output tree    (default /out)

(defconst sidecar-fixed-time (encode-time 0 42 13 20 12 2026)
  "2026-12-20 13:42:00, the container's local time (TZ=UTC): design D3's clock.")

(defun sidecar--org-files (dir)
  "Every `.org' file under DIR, relative to DIR, `/'-separated, sorted.
Hidden files and directories are skipped."
  (let ((dir (file-name-as-directory dir)))
    (sort
     (mapcar (lambda (f) (file-relative-name f dir))
             (directory-files-recursively
              dir "\\.org\\'" nil
              (lambda (sub) (not (string-match-p "/\\." sub)))))
     #'string<)))

(defun sidecar--unit-char (u)
  (cond ((eq u 'hour) "h") ((eq u 'day) "d") ((eq u 'week) "w")
        ((eq u 'month) "m") ((eq u 'year) "y") (t "")))

(defun sidecar--ts-json (ts)
  "TS is an org-element timestamp object (or nil). JSON-ready value or :null."
  (if (null ts)
      :null
    (let* ((y (org-element-property :year-start ts))
           (mo (org-element-property :month-start ts))
           (d (org-element-property :day-start ts))
           (h (org-element-property :hour-start ts))
           (mi (org-element-property :minute-start ts))
           (ye (org-element-property :year-end ts))
           (moe (org-element-property :month-end ts))
           (de (org-element-property :day-end ts))
           (rtype (org-element-property :repeater-type ts))
           (rval (org-element-property :repeater-value ts))
           (runit (org-element-property :repeater-unit ts))
           (wtype (org-element-property :warning-type ts))
           (wval (org-element-property :warning-value ts))
           (wunit (org-element-property :warning-unit ts))
           (alist (list (cons 'date (format "%04d-%02d-%02d" y mo d)))))
      (when h (push (cons 'time (format "%02d:%02d" h mi)) alist))
      (when rtype
        (push (cons 'repeater
                     (concat (cond ((eq rtype 'cumulate) "+")
                                   ((eq rtype 'catch-up) "++")
                                   ((eq rtype 'restart) ".+")
                                   (t "+"))
                             (number-to-string rval) (sidecar--unit-char runit)))
              alist))
      (when wtype
        (push (cons 'warning
                     (concat (if (eq wtype 'first) "--" "-")
                             (number-to-string wval) (sidecar--unit-char wunit)))
              alist))
      (when (and de (or (/= de d) (/= moe mo) (/= ye y)))
        (push (cons 'end (format "%04d-%02d-%02d" ye moe de)) alist))
      alist)))

(defun sidecar--heading-json (hl ordinal)
  "HL is an org-element headline object; ORDINAL its 0-based index."
  (let* ((kw (org-element-property :todo-keyword hl))
         (pri (org-element-property :priority hl))
         (title (string-trim (or (org-element-property :raw-value hl) "")))
         (begin (org-element-property :begin hl))
         (level (org-element-property :level hl))
         (tags (sort (org-with-point-at begin (org-get-tags)) #'string<)))
    (list (cons 'ordinal ordinal)
          (cons 'level level)
          (cons 'keyword (or kw :null))
          (cons 'priority (if pri (char-to-string pri) :null))
          (cons 'title title)
          (cons 'tags (vconcat tags))
          (cons 'scheduled (sidecar--ts-json (org-element-property :scheduled hl)))
          (cons 'deadline (sidecar--ts-json (org-element-property :deadline hl)))
          (cons 'closed (sidecar--ts-json (org-element-property :closed hl))))))

(defun sidecar--read-org-buffer (file)
  "Insert FILE's bytes into the current (empty) buffer, decoded as utf-8 with
end-of-line detection (so CRLF files are read, and written back, as CRLF),
then turn on `org-mode' without its hooks."
  (let ((coding-system-for-read 'utf-8))
    (insert-file-contents file))
  (delay-mode-hooks (org-mode)))

(defun sidecar-tasks ()
  "Dump every headline of every note under NOTES_SRC to OUT as JSON."
  (let* ((src (sidecar-env "NOTES_SRC" "/notes"))
         (out (sidecar-env "OUT" "/out/tasks.json"))
         (files
          (mapcar
           (lambda (rel)
             (let (headings (ordinal -1))
               (with-temp-buffer
                 (sidecar--read-org-buffer (expand-file-name rel src))
                 (org-element-map (org-element-parse-buffer) 'headline
                   (lambda (hl)
                     (setq ordinal (1+ ordinal))
                     (push (sidecar--heading-json hl ordinal) headings))))
               (list (cons 'path rel) (cons 'headings (vconcat (nreverse headings))))))
           (sidecar--org-files src))))
    (make-directory (file-name-directory out) t)
    (let ((coding-system-for-write 'utf-8))
      (with-temp-file out
        (insert (json-serialize (list (cons 'files (vconcat files)))) "\n")))))

(defun sidecar--goto-first-open-task ()
  "Move point to the first heading whose keyword is an open (not-done) one.
Returns point, or nil when there is none."
  (goto-char (point-min))
  (catch 'found
    (while (not (eobp))
      (when (and (org-at-heading-p) (member (org-get-todo-state) org-not-done-keywords))
        (throw 'found (point)))
      (forward-line 1))
    nil))

(defun sidecar-complete ()
  "Apply `org-todo' 'done to the first open task of every file under
COMPLETE_DIR (default NOTES_SRC/completion), writing each result to
OUT_DIR under the same relative path. A file with no open task is copied
unchanged."
  (setq org-log-done 'time
        org-log-into-drawer nil
        org-adapt-indentation nil
        org-todo-log-states nil)
  (advice-add 'current-time :override (lambda () sidecar-fixed-time))
  (let* ((src (sidecar-env "COMPLETE_DIR"
                            (expand-file-name "completion" (sidecar-env "NOTES_SRC" "/notes"))))
         (out-dir (sidecar-env "OUT_DIR" "/out")))
    (dolist (rel (sidecar--org-files src))
      (with-temp-buffer
        (sidecar--read-org-buffer (expand-file-name rel src))
        (when (sidecar--goto-first-open-task)
          (org-todo 'done))
        (let ((out-file (expand-file-name rel out-dir))
              (coding-system-for-write buffer-file-coding-system))
          (make-directory (file-name-directory (expand-file-name rel out-dir)) t)
          (write-region (point-min) (point-max) out-file nil 'quiet))))))

;;; sidecar.el ends here
