;;; subtree-oracle.el --- what Emacs does, for subtree.ts  -*- lexical-binding: t -*-

;; Usage: emacs -Q --batch -l subtree-oracle.el REQUEST.json RESULT.json
;; For every heading of every text in REQUEST, runs `org-cut-subtree' and
;; `org-move-subtree-up' / `-down' on a freshly read file and records the text
;; Emacs would save, or null where org refuses the move.

(require 'org)

(defun oracle--run (text nth op)
  "Read TEXT as a file, run OP on its NTH heading, return the saved text."
  (let ((in (make-temp-file "oracle" nil ".org"))
        (out (make-temp-file "oracle" nil ".org")))
    (unwind-protect
        (progn
          (let ((coding-system-for-write 'utf-8-unix))
            (write-region text nil in nil 'quiet))
          (with-temp-buffer
            ;; The line ending is detected, as when visiting the file.
            (let ((coding-system-for-read 'utf-8))
              (insert-file-contents in))
            (let ((coding last-coding-system-used))
              (org-mode)
              (goto-char (point-min))
              (re-search-forward "^\\*+ " nil nil (1+ nth))
              (beginning-of-line)
              (funcall op)
              (let ((coding-system-for-write coding))
                (write-region (point-min) (point-max) out nil 'quiet))))
          (with-temp-buffer
            (let ((coding-system-for-read 'utf-8-unix))
              (insert-file-contents out))
            (buffer-string)))
      (delete-file in)
      (delete-file out))))

(defun oracle--headings (text)
  "The heading lines of TEXT, in order."
  (let (lines)
    (dolist (line (split-string text "\r?\n"))
      (when (string-match-p "\\`\\*+ " line)
        (push line lines)))
    (nreverse lines)))

(defun oracle--case (case steps)
  (let ((text (gethash "text" case))
        (nth -1))
    (vconcat
     (mapcar
      (lambda (line)
        (setq nth (1+ nth))
        (let ((moves (make-hash-table :test 'equal)))
          (mapc (lambda (n)
                  (puthash (number-to-string n)
                           (condition-case nil
                               (oracle--run text nth
                                            (lambda ()
                                              (if (< n 0)
                                                  (org-move-subtree-up (- n))
                                                (org-move-subtree-down n))))
                             (user-error :null))
                           moves))
                steps)
          `((line . ,line)
            (deleted . ,(oracle--run text nth #'org-cut-subtree))
            (moves . ,moves))))
      (oracle--headings text)))))

(let* ((request-file (pop command-line-args-left))
       (result-file (pop command-line-args-left))
       (request (with-temp-buffer
                  (let ((coding-system-for-read 'utf-8-unix))
                    (insert-file-contents request-file))
                  (json-parse-buffer)))
       (steps (gethash "steps" request))
       (result `((emacs . ,emacs-version)
                 (org . ,(org-version))
                 (cases . ,(vconcat
                            (mapcar (lambda (c)
                                      `((name . ,(gethash "name" c))
                                        (text . ,(gethash "text" c))
                                        (headings . ,(oracle--case c steps))))
                                    (gethash "cases" request)))))))
  (let ((coding-system-for-write 'utf-8-unix))
    (write-region (json-serialize result :null-object :null) nil result-file)))

;;; subtree-oracle.el ends here
