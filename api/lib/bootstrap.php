<?php
/**
 * Shared bootstrap for the TTT forms backend (public API + admin panel).
 * Plain PHP 7.4+ / 8.x, no database, no Composer. Works on Hostinger shared hosting.
 *
 * Folder layout (all inside public_html):
 *   api/lib/          this library (blocked from the web by api/.htaccess)
 *   api/forms/        one schema file per form, e.g. training.php
 *   storage/          submissions + uploaded photos (blocked from the web by storage/.htaccess)
 */

if (!defined('TTT_APP')) {
    define('TTT_APP', true);
}

date_default_timezone_set('Asia/Karachi');
ini_set('display_errors', '0');      // never leak warnings into JSON / pages; errors go to the server log
ini_set('log_errors', '1');

define('TTT_ROOT', dirname(__DIR__, 2));                 // public_html
define('TTT_FORMS_DIR', dirname(__DIR__) . '/forms');
define('TTT_STORAGE', TTT_ROOT . '/storage');             // change to a folder outside public_html if you ever want to
define('TTT_DATA_DIR', TTT_STORAGE . '/submissions');
define('TTT_UPLOAD_DIR', TTT_STORAGE . '/uploads');
define('TTT_RATE_DIR', TTT_STORAGE . '/ratelimit');

/* ------------------------------------------------------------------ */
/*  HTTP helpers                                                       */
/* ------------------------------------------------------------------ */

function ttt_no_cache(): void
{
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Pragma: no-cache');
    header('Expires: Thu, 01 Jan 1970 00:00:00 GMT');
}

function ttt_base_security_headers(): void
{
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
    header('X-Frame-Options: DENY');
}

function ttt_json($data, int $status = 200): void
{
    http_response_code($status);
    ttt_no_cache();
    ttt_base_security_headers();
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function ttt_client_ip(): string
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    return filter_var($ip, FILTER_VALIDATE_IP) ? $ip : '0.0.0.0';
}

function ttt_is_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        return true;
    }
    return strtolower($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
}

/* ------------------------------------------------------------------ */
/*  Text helpers                                                       */
/* ------------------------------------------------------------------ */

function ttt_strlen(string $s): int
{
    return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : strlen($s);
}

/** Trim and remove control characters (keeps newlines/tabs for textareas). */
function ttt_clean_text(string $s, bool $multiline = false): string
{
    if (!preg_match('//u', $s)) {             // invalid UTF-8
        $s = function_exists('mb_convert_encoding') ? mb_convert_encoding($s, 'UTF-8', 'UTF-8') : '';
    }
    $pattern = $multiline ? '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u' : '/[\x00-\x1F\x7F]/u';
    $s = preg_replace($pattern, '', $s);
    if ($multiline) {
        $s = str_replace("\r\n", "\n", $s);
    }
    return trim($s);
}

/* ------------------------------------------------------------------ */
/*  Forms registry                                                     */
/* ------------------------------------------------------------------ */

/** Form ids are file names in api/forms (letters, digits, dash). */
function ttt_valid_form_id(string $id): bool
{
    return (bool) preg_match('/^[a-z0-9-]{1,40}$/', $id);
}

function ttt_load_form(string $id): ?array
{
    if (!ttt_valid_form_id($id)) {
        return null;
    }
    $file = TTT_FORMS_DIR . '/' . $id . '.php';
    if (!is_file($file)) {
        return null;
    }
    $form = require $file;
    if (!is_array($form)) {
        return null;
    }
    $form['id'] = $id;
    return $form;
}

/** All forms, used to build the admin sidebar tabs. */
function ttt_all_forms(): array
{
    $forms = [];
    foreach (glob(TTT_FORMS_DIR . '/*.php') ?: [] as $file) {
        $form = ttt_load_form(basename($file, '.php'));
        if ($form) {
            $forms[$form['id']] = $form;
        }
    }
    uasort($forms, function ($a, $b) {
        return ($a['order'] ?? 100) <=> ($b['order'] ?? 100);
    });
    return $forms;
}

/** The subset of a schema that is safe to send to the browser. */
function ttt_public_schema(array $form): array
{
    $fields = [];
    foreach ($form['fields'] as $f) {
        $pub = [];
        foreach (['name', 'type', 'label', 'required', 'placeholder', 'help', 'options', 'max', 'min',
                  'max_mb', 'width', 'rows', 'accept'] as $k) {
            if (array_key_exists($k, $f)) {
                $pub[$k] = $f[$k];
            }
        }
        $fields[] = $pub;
    }
    return [
        'id'           => $form['id'],
        'title'        => $form['title'] ?? '',
        'submit_label' => $form['submit_label'] ?? 'Submit',
        'success'      => $form['success_message'] ?? 'Thank you! Your form has been submitted.',
        'fields'       => $fields,
    ];
}

/* ------------------------------------------------------------------ */
/*  Storage (JSON file, exclusive lock on every write)                 */
/* ------------------------------------------------------------------ */

function ttt_ensure_dir(string $dir): void
{
    if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) {
        throw new RuntimeException('Cannot create storage folder');
    }
}

function ttt_data_file(string $formId): string
{
    return TTT_DATA_DIR . '/' . $formId . '.json';
}

/** Read all records (shared lock). */
function ttt_read_records(string $formId): array
{
    $file = ttt_data_file($formId);
    if (!is_file($file)) {
        return [];
    }
    $fh = fopen($file, 'rb');
    if (!$fh) {
        throw new RuntimeException('Cannot open data file');
    }
    flock($fh, LOCK_SH);
    $raw = stream_get_contents($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    $data = json_decode($raw ?: '[]', true);
    return is_array($data) ? $data : [];
}

/**
 * Atomically read-modify-write the records of a form under LOCK_EX.
 * $mutator receives the current array and must return the new array.
 */
function ttt_update_records(string $formId, callable $mutator)
{
    ttt_ensure_dir(TTT_DATA_DIR);
    $file = ttt_data_file($formId);
    $fh = fopen($file, 'c+b');
    if (!$fh) {
        throw new RuntimeException('Cannot open data file');
    }
    try {
        if (!flock($fh, LOCK_EX)) {
            throw new RuntimeException('Cannot lock data file');
        }
        $raw = stream_get_contents($fh);
        $records = json_decode($raw ?: '[]', true);
        if (!is_array($records)) {
            // never overwrite a file we could not parse: keep a copy first
            @copy($file, $file . '.corrupt-' . date('Ymd-His'));
            $records = [];
        }
        $result = null;
        $records = $mutator($records, $result);
        $json = json_encode(array_values($records), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
        if ($json === false) {
            throw new RuntimeException('Cannot encode data');
        }
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, $json);
        fflush($fh);
        flock($fh, LOCK_UN);
        return $result;
    } finally {
        fclose($fh);
    }
}

function ttt_new_id(string $prefix, array $existing): string
{
    $taken = [];
    foreach ($existing as $r) {
        $taken[$r['id'] ?? ''] = true;
    }
    do {
        $id = $prefix . '-' . date('ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
    } while (isset($taken[$id]));
    return $id;
}

/* ------------------------------------------------------------------ */
/*  Simple file-based rate limiting                                    */
/* ------------------------------------------------------------------ */

/**
 * Returns true if the action is allowed. Records the hit when $record is true.
 * $bucket e.g. "submit-training" or "login".
 */
function ttt_rate_limit(string $bucket, int $max, int $windowSeconds, bool $record = true): bool
{
    ttt_ensure_dir(TTT_RATE_DIR);
    $key = hash('sha256', $bucket . '|' . ttt_client_ip());
    $file = TTT_RATE_DIR . '/' . $key . '.json';
    $now = time();
    $fh = fopen($file, 'c+b');
    if (!$fh) {
        return true;                        // never block users because of a storage problem
    }
    flock($fh, LOCK_EX);
    $hits = json_decode(stream_get_contents($fh) ?: '[]', true);
    $hits = array_values(array_filter(is_array($hits) ? $hits : [], function ($t) use ($now, $windowSeconds) {
        return is_int($t) && $t > $now - $windowSeconds;
    }));
    $allowed = count($hits) < $max;
    if ($allowed && $record) {
        $hits[] = $now;
    }
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($hits));
    flock($fh, LOCK_UN);
    fclose($fh);
    return $allowed;
}

function ttt_rate_limit_clear(string $bucket): void
{
    $file = TTT_RATE_DIR . '/' . hash('sha256', $bucket . '|' . ttt_client_ip()) . '.json';
    if (is_file($file)) {
        @unlink($file);
    }
}

/* ------------------------------------------------------------------ */
/*  Image upload handling                                              */
/* ------------------------------------------------------------------ */

const TTT_IMAGE_TYPES = [
    IMAGETYPE_JPEG => ['ext' => 'jpg',  'mime' => 'image/jpeg'],
    IMAGETYPE_PNG  => ['ext' => 'png',  'mime' => 'image/png'],
    IMAGETYPE_WEBP => ['ext' => 'webp', 'mime' => 'image/webp'],
];

/**
 * Validate an uploaded image and move it into storage/uploads/<dir>/.
 * Returns [record, error]. record = file info array, error = message string.
 */
function ttt_store_image(array $file, array $field, string $dir): array
{
    $maxBytes = (int) round(($field['max_mb'] ?? 5) * 1024 * 1024);
    $err = $file['error'] ?? UPLOAD_ERR_NO_FILE;
    if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
        return [null, 'The photo is too large. Maximum size is ' . ($field['max_mb'] ?? 5) . ' MB.'];
    }
    if ($err !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'] ?? '')) {
        return [null, 'The photo could not be uploaded. Please try again.'];
    }
    $size = (int) filesize($file['tmp_name']);
    if ($size <= 0 || $size > $maxBytes) {
        return [null, 'The photo is too large. Maximum size is ' . ($field['max_mb'] ?? 5) . ' MB.'];
    }
    $info = @getimagesize($file['tmp_name']);
    if (!$info || !isset(TTT_IMAGE_TYPES[$info[2]])) {
        return [null, 'Please upload a JPG, PNG or WEBP image.'];
    }
    $type = TTT_IMAGE_TYPES[$info[2]];
    if (function_exists('finfo_open')) {
        $fi = finfo_open(FILEINFO_MIME_TYPE);
        $mime = $fi ? finfo_file($fi, $file['tmp_name']) : $type['mime'];
        if ($fi) {
            finfo_close($fi);
        }
        if ($mime !== $type['mime']) {
            return [null, 'Please upload a JPG, PNG or WEBP image.'];
        }
    }
    [$w, $h] = $info;
    if ($w < 50 || $h < 50 || $w > 12000 || $h > 12000) {
        return [null, 'The photo dimensions are not supported.'];
    }

    $target = TTT_UPLOAD_DIR . '/' . $dir;
    ttt_ensure_dir($target);
    $name = date('Ymd-His') . '-' . bin2hex(random_bytes(8)) . '.' . $type['ext'];
    if (!move_uploaded_file($file['tmp_name'], $target . '/' . $name)) {
        return [null, 'The photo could not be saved. Please try again.'];
    }
    @chmod($target . '/' . $name, 0644);
    $thumb = ttt_make_thumb($target . '/' . $name, $info[2], $target . '/thumbs', $name);

    $original = ttt_clean_text((string) ($file['name'] ?? ''));
    return [[
        'file'          => $name,
        'thumb'         => $thumb,
        'mime'          => $type['mime'],
        'size'          => $size,
        'width'         => $w,
        'height'        => $h,
        'original_name' => substr($original, 0, 120),
    ], null];
}

/** Remove a stored photo and its thumbnail (used when a submission is rejected, a photo is replaced or a record is deleted). */
function ttt_delete_stored_image(array $form, array $stored): void
{
    $dir = TTT_UPLOAD_DIR . '/' . ($form['photo_dir'] ?? $form['id']);
    @unlink($dir . '/' . basename($stored['file']));
    if (!empty($stored['thumb'])) {
        @unlink($dir . '/thumbs/' . basename($stored['thumb']));
    }
}

/** 240px JPEG thumbnail for the admin table (skipped silently when GD is unavailable). */
function ttt_make_thumb(string $src, int $type, string $dir, string $name): ?string
{
    if (!function_exists('imagecreatetruecolor')) {
        return null;
    }
    $loader = [IMAGETYPE_JPEG => 'imagecreatefromjpeg', IMAGETYPE_PNG => 'imagecreatefrompng',
               IMAGETYPE_WEBP => 'imagecreatefromwebp'][$type] ?? null;
    if (!$loader || !function_exists($loader)) {
        return null;
    }
    try {
        $img = @$loader($src);
        if (!$img) {
            return null;
        }
        $w = imagesx($img);
        $h = imagesy($img);
        $side = min($w, $h);                                   // centre square crop
        $size = 240;
        $out = imagecreatetruecolor($size, $size);
        imagefill($out, 0, 0, imagecolorallocate($out, 255, 255, 255));
        imagecopyresampled($out, $img, 0, 0, (int) (($w - $side) / 2), (int) (($h - $side) / 2), $size, $size, $side, $side);
        ttt_ensure_dir($dir);
        $thumbName = pathinfo($name, PATHINFO_FILENAME) . '.jpg';
        imagejpeg($out, $dir . '/' . $thumbName, 82);
        imagedestroy($img);
        imagedestroy($out);
        return $thumbName;
    } catch (Throwable $e) {
        return null;
    }
}

/* ------------------------------------------------------------------ */
/*  Field validation (driven by the form schema)                       */
/* ------------------------------------------------------------------ */

/**
 * Validates $_POST against the schema. Returns [values, errors].
 * Image fields are handled separately (ttt_store_image).
 */
function ttt_validate_fields(array $form, array $input): array
{
    $values = [];
    $errors = [];
    foreach ($form['fields'] as $f) {
        $name = $f['name'];
        $type = $f['type'] ?? 'text';
        if ($type === 'photo') {
            continue;
        }
        $label = $f['label'] ?? $name;
        $required = !empty($f['required']);
        $raw = $input[$name] ?? '';
        if (is_array($raw)) {
            $raw = '';
        }
        $value = ttt_clean_text((string) $raw, $type === 'textarea');

        if ($value === '') {
            if ($required) {
                $errors[$name] = $label . ' is required.';
            }
            $values[$name] = '';
            continue;
        }
        $max = (int) ($f['max'] ?? ($type === 'textarea' ? 2000 : 150));
        if (in_array($type, ['text', 'textarea', 'email', 'tel'], true) && ttt_strlen($value) > $max) {
            $errors[$name] = $label . ' must be at most ' . $max . ' characters.';
            continue;
        }
        switch ($type) {
            case 'email':
                if (!filter_var($value, FILTER_VALIDATE_EMAIL)) {
                    $errors[$name] = 'Please enter a valid email address.';
                }
                break;
            case 'tel':
                $digits = preg_replace('/\D/', '', $value);
                if (!preg_match('/^\+?[0-9 ()\-]{7,20}$/', $value) || strlen($digits) < 7 || strlen($digits) > 15) {
                    $errors[$name] = 'Please enter a valid phone number.';
                }
                break;
            case 'number':
                if (!is_numeric($value)) {
                    $errors[$name] = $label . ' must be a number.';
                } elseif (isset($f['min']) && $value < $f['min']) {
                    $errors[$name] = $label . ' must be at least ' . $f['min'] . '.';
                } elseif (isset($f['max']) && $value > $f['max']) {
                    $errors[$name] = $label . ' must be at most ' . $f['max'] . '.';
                }
                break;
            case 'date':
                $d = DateTime::createFromFormat('Y-m-d', $value);
                if (!$d || $d->format('Y-m-d') !== $value) {
                    $errors[$name] = 'Please enter a valid date.';
                }
                break;
            case 'select':
            case 'radio':
                if (!in_array($value, array_map('strval', $f['options'] ?? []), true)) {
                    $errors[$name] = 'Please choose a valid option for ' . $label . '.';
                }
                break;
        }
        $values[$name] = $value;
    }
    return [$values, $errors];
}
