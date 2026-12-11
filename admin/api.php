<?php
/**
 * /admin/api.php  —  session-protected data endpoint for the dashboard.
 *   GET  ?action=list&form=training
 *   GET  ?action=file&form=training&id=TRN-...&field=photo[&size=thumb][&download=1]   (photo = old name)
 *   POST ?action=status   body: form, id, status                          header: X-CSRF-Token
 *   POST ?action=update   body: form, id, <field values>, [new files], [remove_<field>=1] header: X-CSRF-Token
 *   POST ?action=delete   body: form, id                                  header: X-CSRF-Token
 */
require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/auth.php';

const ADMIN_STATUSES = [
    'new'       => 'New',
    'reviewed'  => 'Reviewed',
    'contacted' => 'Contacted',
    'accepted'  => 'Accepted',
    'rejected'  => 'Rejected',
];

admin_security_headers();

if (!admin_is_logged_in()) {
    ttt_json(['ok' => false, 'message' => 'Your session has expired. Please sign in again.', 'login' => true], 401);
}

$action = (string) ($_GET['action'] ?? '');
$form = ttt_load_form((string) ($_GET['form'] ?? $_POST['form'] ?? ''));
if (!$form) {
    ttt_json(['ok' => false, 'message' => 'Form not found.'], 404);
}

/** POST + valid CSRF header, or stop with a JSON error. */
function admin_require_post(): void
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        ttt_json(['ok' => false, 'message' => 'Method not allowed.'], 405);
    }
    if (!admin_check_csrf($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) {
        ttt_json(['ok' => false, 'message' => 'Security token expired. Please reload the page.'], 403);
    }
}

function admin_find_record(array $form, string $id): ?array
{
    foreach (ttt_read_records($form['id']) as $r) {
        if (($r['id'] ?? '') === $id) {
            return $r;
        }
    }
    return null;
}

switch ($action) {
    case 'list':
        $records = ttt_read_records($form['id']);
        usort($records, function ($a, $b) {
            return strcmp($b['created_at'] ?? '', $a['created_at'] ?? '');
        });
        $fields = [];
        foreach (ttt_public_schema($form)['fields'] as $f) {
            $f['label'] = $f['label'] ?? $f['name'];
            $f['type'] = $f['type'] ?? 'text';
            $fields[] = $f;
        }
        $out = [];
        foreach ($records as $r) {
            $files = [];
            foreach (($r['files'] ?? []) as $field => $info) {
                $base = 'api.php?action=file&form=' . rawurlencode($form['id']) . '&id=' . rawurlencode($r['id'])
                      . '&field=' . rawurlencode($field);
                $files[$field] = [
                    'url'           => $base,
                    'thumb'         => $base . (empty($info['thumb']) ? '' : '&size=thumb'),
                    'download'      => $base . '&download=1',
                    'kind'          => $info['kind'] ?? 'image',
                    'ext'           => $info['ext'] ?? strtolower(pathinfo((string) ($info['file'] ?? ''), PATHINFO_EXTENSION)),
                    'viewable'      => in_array($info['mime'] ?? '', ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], true),
                    'mime'          => $info['mime'] ?? '',
                    'size'          => $info['size'] ?? 0,
                    'width'         => $info['width'] ?? null,
                    'height'        => $info['height'] ?? null,
                    'original_name' => $info['original_name'] ?? '',
                ];
            }
            $out[] = [
                'id'         => $r['id'],
                'created_at' => $r['created_at'] ?? '',
                'updated_at' => $r['updated_at'] ?? null,
                'status'     => $r['status'] ?? 'new',
                'fields'     => $r['fields'] ?? [],
                'files'      => $files,
                'meta'       => $r['meta'] ?? [],
            ];
        }
        ttt_json([
            'ok'       => true,
            'form'     => [
                'id'           => $form['id'],
                'title'        => $form['title'] ?? '',
                'fields'       => $fields,
                'name_field'    => $form['name_field'] ?? null,
                'table_columns' => $form['table_columns'] ?? array_map(function ($f) {
                    return ['fields' => [$f]];
                }, $form['table_fields'] ?? []),
                'filter_fields' => $form['filter_fields'] ?? [],
            ],
            'statuses' => ADMIN_STATUSES,
            'records'  => $out,
        ]);
        break;

    case 'file':
    case 'photo':
        $record = admin_find_record($form, (string) ($_GET['id'] ?? ''));
        $field = (string) ($_GET['field'] ?? '');
        $info = $record['files'][$field] ?? null;
        if (!$info || empty($info['file'])) {
            http_response_code(404);
            exit('Not found');
        }
        $dir = ttt_stored_dir($form, $info);
        $thumb = ($_GET['size'] ?? '') === 'thumb' && !empty($info['thumb']);
        $path = $thumb ? $dir . '/thumbs/' . basename($info['thumb']) : $dir . '/' . basename($info['file']);
        if (!is_file($path)) {
            http_response_code(404);
            exit('Not found');
        }
        $mime = $thumb ? 'image/jpeg' : ($info['mime'] ?? 'application/octet-stream');
        $known = array_column(TTT_DOC_TYPES, 'mime');
        if (!in_array($mime, $known, true)) {
            $mime = 'application/octet-stream';
        }
        // images and PDFs can open in the browser; Word files (and anything unknown) always download
        $inline = !isset($_GET['download']) && in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], true);
        $ext = pathinfo($path, PATHINFO_EXTENSION);
        $label = $field === 'photo' ? 'photo' : $field;
        $niceName = preg_replace('/[^A-Za-z0-9_-]+/', '-', $record['id'] . '-' . ($record['fields'][$form['name_field'] ?? ''] ?? '') . '-' . $label);
        header_remove('Content-Security-Policy');
        header_remove('X-Frame-Options');
        if ($mime === 'application/pdf') {
            // the browser's PDF viewer does not run inside a CSP sandbox
            header("Content-Security-Policy: default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'");
            header('X-Frame-Options: SAMEORIGIN');
        } else {
            header("Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox");
            header('X-Frame-Options: SAMEORIGIN');
        }
        header('Content-Type: ' . $mime);
        header('Content-Length: ' . filesize($path));
        header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment') . '; filename="' . trim(preg_replace('/-+/', '-', $niceName), '-') . '.' . $ext . '"');
        header('Cache-Control: private, max-age=600');
        header_remove('Pragma');
        // an explicit Expires stops Apache mod_expires from applying its 1-year image rule
        header('Expires: ' . gmdate('D, d M Y H:i:s', time() + 600) . ' GMT');
        readfile($path);
        exit;

    case 'status':
        admin_require_post();
        $id = (string) ($_POST['id'] ?? '');
        $status = (string) ($_POST['status'] ?? '');
        if (!isset(ADMIN_STATUSES[$status])) {
            ttt_json(['ok' => false, 'message' => 'Invalid status.'], 422);
        }
        $found = ttt_update_records($form['id'], function (array $records, &$result) use ($id, $status) {
            $result = false;
            foreach ($records as &$r) {
                if (($r['id'] ?? '') === $id) {
                    $r['status'] = $status;
                    $r['status_updated_at'] = date('c');
                    $result = true;
                }
            }
            unset($r);
            return $records;
        });
        if (!$found) {
            ttt_json(['ok' => false, 'message' => 'Submission not found.'], 404);
        }
        ttt_json(['ok' => true, 'status' => $status]);
        break;

    case 'update':
        admin_require_post();
        $id = (string) ($_POST['id'] ?? '');
        $existing = admin_find_record($form, $id);
        if (!$existing) {
            ttt_json(['ok' => false, 'message' => 'Submission not found. It may have been deleted.'], 404);
        }
        // same rules as the public form
        [$values, $errors] = ttt_validate_fields($form, $_POST);

        // files: keep the current one unless a new file is uploaded or the admin removes an optional one
        $remove = [];
        foreach ($form['fields'] as $f) {
            if (ttt_is_file_field($f) && empty($f['required']) && !empty($_POST['remove_' . $f['name']])) {
                $remove[] = $f['name'];
            }
        }
        $newFiles = ttt_handle_uploads($form, $errors, $existing['files'] ?? [], $remove);
        if ($errors) {
            ttt_json(['ok' => false, 'message' => 'Please correct the highlighted fields.', 'errors' => $errors], 422);
        }

        $replaced = [];
        $found = ttt_update_records($form['id'], function (array $records, &$result) use ($id, $values, $newFiles, $remove, &$replaced) {
            $result = false;
            foreach ($records as &$r) {
                if (($r['id'] ?? '') !== $id) {
                    continue;
                }
                // keep values of fields that are no longer in the form schema
                $r['fields'] = array_merge($r['fields'] ?? [], $values);
                foreach ($newFiles as $name => $stored) {
                    if (!empty($r['files'][$name])) {
                        $replaced[] = $r['files'][$name];
                    }
                    $r['files'][$name] = $stored;
                }
                foreach ($remove as $name) {
                    if (!isset($newFiles[$name]) && !empty($r['files'][$name])) {
                        $replaced[] = $r['files'][$name];
                        unset($r['files'][$name]);
                    }
                }
                $r['updated_at'] = date('c');
                $result = true;
            }
            unset($r);
            return $records;
        });
        if (!$found) {
            foreach ($newFiles as $stored) {
                ttt_delete_stored_image($form, $stored);
            }
            ttt_json(['ok' => false, 'message' => 'Submission not found. It may have been deleted.'], 404);
        }
        foreach ($replaced as $old) {
            ttt_delete_stored_image($form, $old);
        }
        ttt_json(['ok' => true, 'message' => 'Changes saved.']);
        break;

    case 'delete':
        admin_require_post();
        $id = (string) ($_POST['id'] ?? '');
        $removed = null;
        ttt_update_records($form['id'], function (array $records, &$result) use ($id, &$removed) {
            $keep = [];
            foreach ($records as $r) {
                if (($r['id'] ?? '') === $id && $removed === null) {
                    $removed = $r;
                } else {
                    $keep[] = $r;
                }
            }
            $result = $removed !== null;
            return $keep;
        });
        if ($removed === null) {
            ttt_json(['ok' => false, 'message' => 'Submission not found. It may have been deleted already.'], 404);
        }
        foreach (($removed['files'] ?? []) as $stored) {
            if (is_array($stored) && !empty($stored['file'])) {
                ttt_delete_stored_image($form, $stored);
            }
        }
        ttt_json(['ok' => true, 'message' => 'Submission deleted.']);
        break;

    default:
        ttt_json(['ok' => false, 'message' => 'Unknown action.'], 400);
}
