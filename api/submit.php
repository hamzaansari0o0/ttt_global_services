<?php
/**
 * POST /api/submit.php?form=training   (multipart/form-data)
 * Validates the submission against the form schema, stores the photo in
 * storage/uploads/<photo_dir>/ and appends the record to storage/submissions/<form>.json.
 * Always answers with JSON: {ok:true, id, message} or {ok:false, message, errors:{field:msg}}.
 */
require __DIR__ . '/lib/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    ttt_json(['ok' => false, 'message' => 'Method not allowed.'], 405);
}

// Requests bigger than post_max_size arrive with empty $_POST/$_FILES
if (empty($_POST) && empty($_FILES) && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
    ttt_json(['ok' => false, 'message' => 'The upload is too large. Please choose a smaller photo.'], 413);
}

$form = ttt_load_form((string) ($_GET['form'] ?? $_POST['_form'] ?? ''));
if (!$form) {
    ttt_json(['ok' => false, 'message' => 'Form not found.'], 404);
}

// Same-origin check (browsers always send Origin on POST fetch requests)
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '') {
    $host = parse_url($origin, PHP_URL_HOST);
    if (!$host || strcasecmp($host, explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]) !== 0) {
        ttt_json(['ok' => false, 'message' => 'Request not allowed.'], 403);
    }
}

// Honeypot: real visitors never fill this hidden field
if (trim((string) ($_POST['website'] ?? '')) !== '') {
    ttt_json(['ok' => true, 'id' => '', 'message' => $form['success_message'] ?? 'Thank you!']);
}

if (!ttt_rate_limit('submit-' . $form['id'], 6, 15 * 60, false)) {
    ttt_json(['ok' => false, 'message' => 'Too many submissions from your network. Please try again in a few minutes.'], 429);
}

try {
    [$values, $errors] = ttt_validate_fields($form, $_POST);

    // Image fields
    $files = [];
    foreach ($form['fields'] as $f) {
        if (($f['type'] ?? '') !== 'photo') {
            continue;
        }
        $name = $f['name'];
        $upload = $_FILES[$name] ?? null;
        $hasFile = $upload && ($upload['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE;
        if (!$hasFile) {
            if (!empty($f['required'])) {
                $errors[$name] = ($f['label'] ?? 'Photo') . ' is required.';
            }
            continue;
        }
        if ($errors) {
            continue;                       // don't store files for a submission that will be rejected
        }
        [$stored, $err] = ttt_store_image($upload, $f, $form['photo_dir'] ?? $form['id']);
        if ($err) {
            $errors[$name] = $err;
        } else {
            $files[$name] = $stored;
        }
    }

    if ($errors) {
        // remove any photo already stored for this rejected submission
        foreach ($files as $stored) {
            ttt_delete_stored_image($form, $stored);
        }
        ttt_json(['ok' => false, 'message' => 'Please correct the highlighted fields.', 'errors' => $errors], 422);
    }

    $id = ttt_update_records($form['id'], function (array $records, &$result) use ($form, $values, $files) {
        $result = ttt_new_id($form['id_prefix'] ?? 'SUB', $records);
        $records[] = [
            'id'         => $result,
            'created_at' => date('c'),
            'status'     => 'new',
            'fields'     => $values,
            'files'      => $files,
            'meta'       => [
                'ip'         => ttt_client_ip(),
                'user_agent' => substr(ttt_clean_text((string) ($_SERVER['HTTP_USER_AGENT'] ?? '')), 0, 300),
            ],
        ];
        return $records;
    });
    ttt_rate_limit('submit-' . $form['id'], 6, 15 * 60, true);

    ttt_json([
        'ok'      => true,
        'id'      => $id,
        'message' => $form['success_message'] ?? 'Thank you! Your form has been submitted.',
    ]);
} catch (Throwable $e) {
    error_log('[ttt-forms] submit failed: ' . $e->getMessage());
    if (!empty($files)) {
        foreach ($files as $stored) {
            ttt_delete_stored_image($form, $stored);
        }
    }
    ttt_json(['ok' => false, 'message' => 'Something went wrong on our side. Please try again later.'], 500);
}
