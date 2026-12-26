<?php
/**
 * Customer reviews: database layer.
 *
 * Storage: one SQLite database (PDO) at storage/reviews/reviews.sqlite. It is created and migrated automatically on first use,
 * lives outside the web (storage/.htaccess denies all access) and is never committed to git.
 *
 *   reviewers   one row per person who reviewed: display name, location (public), phone + e-mail (admin only), optional photo.
 *               A reviewer is either an account holder (id = user id) or a guest (id = g_...; recognised again by a private cookie,
 *               so the same browser can edit / delete its own reviews).
 *   reviews     many per reviewer, at most ONE per service (training / trading / traveling / overall) - enforced by UNIQUE
 *   review_log  audit trail of every create / edit / moderation / delete
 *
 * Profile photos are re-encoded server side (square crop, EXIF stripped) into storage/uploads/review-photos/ and served by
 * api/review-photo.php.
 *
 * Plain PHP 7.4+, no Composer. Needs the pdo_sqlite extension (enabled by default on Hostinger).
 */
defined('TTT_APP') || exit;

const TTT_REVIEWS_DIR          = TTT_STORAGE . '/reviews';
const TTT_REVIEWS_DB           = TTT_REVIEWS_DIR . '/reviews.sqlite';
const TTT_REVIEW_PHOTO_DIR     = TTT_UPLOAD_DIR . '/review-photos';
const TTT_REVIEW_SCHEMA        = 2;
const TTT_REVIEW_GUEST_COOKIE  = 'ttt_rvg';
/** true = a new review is visible immediately (the admin can hide it any time); false = it waits for approval in the admin panel. */
const TTT_REVIEWS_AUTO_PUBLISH = true;
/** Same switch for reviews written without an account. Set to false to have every guest review approved in the admin panel first. */
const TTT_REVIEWS_GUEST_AUTO_PUBLISH = true;
const TTT_REVIEW_BODY_MIN      = 20;
const TTT_REVIEW_BODY_MAX      = 1000;
const TTT_REVIEW_TITLE_MAX     = 80;
const TTT_REVIEW_PHOTO_MAX_MB  = 3;

const TTT_REVIEW_SERVICES = [
    'training' => 'Chinese Language Training',
    'trading'  => 'Import / Export Trading',
    'traveling' => 'Travel & Visa',
    'general'  => 'Overall Experience',
];
const TTT_REVIEW_STATUSES = [
    'published' => 'Published',
    'pending'   => 'Pending approval',
    'hidden'    => 'Hidden',
];

/* ------------------------------------------------------------------ */
/*  Database                                                           */
/* ------------------------------------------------------------------ */

function ttt_reviews_available(): bool
{
    return extension_loaded('pdo_sqlite');
}

function ttt_reviews_db(): PDO
{
    static $pdo = null;
    if ($pdo) {
        return $pdo;
    }
    if (!ttt_reviews_available()) {
        throw new RuntimeException('The pdo_sqlite PHP extension is not available on this server.');
    }
    ttt_ensure_dir(TTT_REVIEWS_DIR);
    $pdo = new PDO('sqlite:' . TTT_REVIEWS_DB, null, null, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);
    $pdo->exec('PRAGMA busy_timeout = 8000');
    $pdo->exec('PRAGMA foreign_keys = ON');
    ttt_reviews_migrate($pdo);
    @chmod(TTT_REVIEWS_DB, 0600);
    return $pdo;
}

/** Schema versioning with PRAGMA user_version: add a new `if ($v < N)` block for every future change. */
function ttt_reviews_migrate(PDO $pdo): void
{
    $v = (int) $pdo->query('PRAGMA user_version')->fetchColumn();
    if ($v >= TTT_REVIEW_SCHEMA) {
        return;
    }
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $v = (int) $pdo->query('PRAGMA user_version')->fetchColumn();      // another request may have migrated meanwhile
        if ($v < 1) {
            $services = "'" . implode("','", array_keys(TTT_REVIEW_SERVICES)) . "'";
            $statuses = "'" . implode("','", array_keys(TTT_REVIEW_STATUSES)) . "'";
            $pdo->exec("
                CREATE TABLE reviewers (
                    id             TEXT PRIMARY KEY,                       -- = user id from the accounts store
                    display_name   TEXT NOT NULL,
                    email          TEXT NOT NULL,                          -- snapshot, shown to the admin only
                    email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0,1)),
                    photo          TEXT,                                   -- file stem in storage/uploads/review-photos
                    created_at     TEXT NOT NULL,
                    updated_at     TEXT NOT NULL
                )");
            $pdo->exec("
                CREATE TABLE reviews (
                    id              INTEGER PRIMARY KEY AUTOINCREMENT,
                    public_id       TEXT NOT NULL UNIQUE,                  -- opaque id used in URLs / API
                    reviewer_id     TEXT NOT NULL REFERENCES reviewers(id) ON DELETE CASCADE,
                    service         TEXT NOT NULL CHECK (service IN ($services)),
                    rating          INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
                    title           TEXT NOT NULL DEFAULT '',
                    body            TEXT NOT NULL,
                    status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ($statuses)),
                    admin_note      TEXT NOT NULL DEFAULT '',
                    edited_by_admin INTEGER NOT NULL DEFAULT 0 CHECK (edited_by_admin IN (0,1)),
                    created_at      TEXT NOT NULL,
                    updated_at      TEXT NOT NULL,
                    UNIQUE (reviewer_id, service)
                )");
            $pdo->exec('CREATE INDEX idx_reviews_status_created ON reviews (status, created_at DESC)');
            $pdo->exec('CREATE INDEX idx_reviews_reviewer ON reviews (reviewer_id)');
            $pdo->exec("
                CREATE TABLE review_log (
                    id               INTEGER PRIMARY KEY AUTOINCREMENT,
                    review_public_id TEXT NOT NULL,
                    action           TEXT NOT NULL,
                    actor            TEXT NOT NULL,                        -- 'user' or 'admin'
                    detail           TEXT NOT NULL DEFAULT '',
                    created_at       TEXT NOT NULL
                )");
            $pdo->exec('CREATE INDEX idx_review_log_review ON review_log (review_public_id, id)');
        }
        if ($v < 2) {
            // contact + location for every reviewer; guest reviewers are matched by the hash of a private cookie token
            $pdo->exec("ALTER TABLE reviewers ADD COLUMN phone TEXT NOT NULL DEFAULT ''");              // admin only
            $pdo->exec("ALTER TABLE reviewers ADD COLUMN phone_key TEXT NOT NULL DEFAULT ''");          // last 10 digits: 0300... and +92 300... match
            $pdo->exec("ALTER TABLE reviewers ADD COLUMN location TEXT NOT NULL DEFAULT ''");           // shown on the website
            $pdo->exec('ALTER TABLE reviewers ADD COLUMN guest_hash TEXT');                             // NULL = account holder
            $pdo->exec('CREATE INDEX idx_reviewers_phone ON reviewers (phone_key)');
            $pdo->exec('CREATE UNIQUE INDEX idx_reviewers_guest ON reviewers (guest_hash) WHERE guest_hash IS NOT NULL');
        }
        $pdo->exec('PRAGMA user_version = ' . TTT_REVIEW_SCHEMA);
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
}

function ttt_review_now(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

function ttt_review_new_id(): string
{
    return 'rv_' . bin2hex(random_bytes(6));
}

function ttt_review_log(PDO $pdo, string $publicId, string $action, string $actor, string $detail = ''): void
{
    $pdo->prepare('INSERT INTO review_log (review_public_id, action, actor, detail, created_at) VALUES (?,?,?,?,?)')
        ->execute([$publicId, $action, $actor, mb_substr($detail, 0, 300, 'UTF-8'), ttt_review_now()]);
}

/* ------------------------------------------------------------------ */
/*  Validation                                                         */
/* ------------------------------------------------------------------ */

/**
 * Validates review fields. Returns [clean, errors]. $minBody lets the admin save shorter corrections.
 */
function ttt_review_validate(array $in, int $minBody = TTT_REVIEW_BODY_MIN): array
{
    $errors = [];
    $clean = [];

    $rating = $in['rating'] ?? '';
    if (!is_string($rating) && !is_int($rating)) {
        $rating = '';
    }
    $rating = (string) $rating;
    if (!preg_match('/^[1-5]$/', $rating)) {
        $errors['rating'] = 'Please choose a star rating from 1 to 5.';
    } else {
        $clean['rating'] = (int) $rating;
    }

    $service = is_string($in['service'] ?? null) ? $in['service'] : '';
    if (!isset(TTT_REVIEW_SERVICES[$service])) {
        $errors['service'] = 'Please choose what your review is about.';
    } else {
        $clean['service'] = $service;
    }

    $title = ttt_clean_text(is_string($in['title'] ?? null) ? $in['title'] : '');
    $title = trim(preg_replace('/\s+/u', ' ', $title));
    if (ttt_strlen($title) > TTT_REVIEW_TITLE_MAX) {
        $errors['title'] = 'The headline can be at most ' . TTT_REVIEW_TITLE_MAX . ' characters.';
    }
    $clean['title'] = $title;

    $body = ttt_clean_text(is_string($in['body'] ?? null) ? $in['body'] : '', true);
    $body = trim(preg_replace("/\n{3,}/", "\n\n", $body));
    $len = ttt_strlen($body);
    if ($len < $minBody) {
        $errors['body'] = $len === 0 ? 'Please write a few words about your experience.'
            : 'Please write at least ' . $minBody . ' characters so others get a useful picture.';
    } elseif ($len > TTT_REVIEW_BODY_MAX) {
        $errors['body'] = 'Your review can be at most ' . TTT_REVIEW_BODY_MAX . ' characters.';
    } elseif (preg_match('~https?://|www\.|\b[a-z0-9-]+\.(com|net|org|pk|cn|info|biz|xyz|ru)\b~i', $body . ' ' . $title)) {
        $errors['body'] = 'Please do not include links or web addresses in a review.';
    } elseif (preg_match('/(.)\1{14,}/su', $body)) {
        $errors['body'] = 'Please write your review in normal sentences.';
    }
    $clean['body'] = $body;

    return [$clean, $errors];
}

function ttt_review_clean_name(string $raw, ?string &$clean = null): ?string
{
    $name = trim(preg_replace('/\s+/u', ' ', ttt_clean_text($raw)));
    if (ttt_strlen($name) < 2) {
        return 'Please enter the name to show with your review.';
    }
    if (ttt_strlen($name) > 60) {
        return 'The name can be at most 60 characters.';
    }
    if (!preg_match('/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .\'\-]*$/u', $name)) {
        return 'The name can only contain letters, spaces, dots, apostrophes and hyphens.';
    }
    $clean = $name;
    return null;
}

/** Phone number: stored as +digits (or plain digits), 7-15 digits. Only the admin ever sees it. */
function ttt_review_clean_phone(string $raw, ?string &$clean = null): ?string
{
    $s = preg_replace('/[\s().\-]+/u', '', trim(ttt_clean_text($raw)));
    if ($s === '') {
        return 'Please enter your phone number. It is never shown on the website.';
    }
    if (strpos($s, '00') === 0 && preg_match('/^00\d+$/', $s)) {
        $s = '+' . substr($s, 2);
    }
    $digits = strlen(ltrim($s, '+'));
    if (!preg_match('/^\+?\d+$/', $s) || $digits < 7 || $digits > 15 || preg_match('/^\+?(\d)\1+$/', $s)) {
        return 'Please enter a valid phone number, for example +92 300 1234567.';
    }
    $clean = $s;
    return null;
}

/** Comparable form of a phone number: its last 10 digits, so 0300 1112233, 03001112233 and +92 300 1112233 are the same. */
function ttt_review_phone_key(string $phone): string
{
    $d = preg_replace('/\D/', '', $phone);
    return strlen($d) > 10 ? substr($d, -10) : $d;
}

/** Where the reviewer comes from (city / country). Shown on the website. $required = false lets the admin clear it. */
function ttt_review_clean_location(string $raw, ?string &$clean = null, bool $required = true): ?string
{
    $loc = trim(preg_replace('/\s+/u', ' ', ttt_clean_text($raw)));
    if ($loc === '' && !$required) {
        $clean = '';
        return null;
    }
    if (ttt_strlen($loc) < 2) {
        return 'Please tell us where you are from, for example Lahore, Pakistan.';
    }
    if (ttt_strlen($loc) > 60) {
        return 'The location can be at most 60 characters.';
    }
    if (preg_match('~https?://|www\.|@~i', $loc) || !preg_match('/^[\p{L}\p{M}][\p{L}\p{M}\p{N} .,\'\-\/()]*$/u', $loc)) {
        return 'Please enter a city and/or country, for example Lahore, Pakistan.';
    }
    $clean = $loc;
    return null;
}

/* ------------------------------------------------------------------ */
/*  Profile photos                                                     */
/* ------------------------------------------------------------------ */

function ttt_review_memory_limit(): int
{
    $v = trim((string) ini_get('memory_limit'));
    if ($v === '' || $v === '-1') {
        return PHP_INT_MAX;
    }
    $n = (int) $v;
    switch (strtolower(substr($v, -1))) {
        case 'g': return $n * 1024 * 1024 * 1024;
        case 'm': return $n * 1024 * 1024;
        case 'k': return $n * 1024;
    }
    return $n;
}

/**
 * Validates an uploaded profile photo and stores a 480px and a 120px square JPEG (EXIF removed, nothing of the original kept).
 * Returns [stem|null, error|null]; stem = null with no error means "no file was sent".
 */
function ttt_review_process_photo(array $file): array
{
    $err = $file['error'] ?? UPLOAD_ERR_NO_FILE;
    if ($err === UPLOAD_ERR_NO_FILE) {
        return [null, null];
    }
    $max = TTT_REVIEW_PHOTO_MAX_MB;
    if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) {
        return [null, 'The photo is too large. Maximum size is ' . $max . ' MB.'];
    }
    if ($err !== UPLOAD_ERR_OK || !is_uploaded_file($file['tmp_name'] ?? '')) {
        return [null, 'The photo could not be uploaded. Please try again.'];
    }
    $size = (int) filesize($file['tmp_name']);
    if ($size <= 0 || $size > $max * 1024 * 1024) {
        return [null, 'The photo is too large. Maximum size is ' . $max . ' MB.'];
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
    if ($w < 80 || $h < 80) {
        return [null, 'The photo is too small. Please use an image of at least 80 x 80 pixels.'];
    }
    if (!function_exists('imagecreatetruecolor')) {
        return [null, 'Photo upload is not available right now. You can post your review without a photo.'];
    }
    $loader = [IMAGETYPE_JPEG => 'imagecreatefromjpeg', IMAGETYPE_PNG => 'imagecreatefrompng', IMAGETYPE_WEBP => 'imagecreatefromwebp'][$info[2]] ?? null;
    if (!$loader || !function_exists($loader)) {
        return [null, 'This image type is not supported on our server. Please use a JPG or PNG photo.'];
    }
    // decoding needs roughly width * height * 5 bytes of memory: refuse what would crash the request
    if ($w * $h * 5 > max(0, ttt_review_memory_limit() - memory_get_usage(true) - 8 * 1024 * 1024)) {
        return [null, 'This photo has too many pixels. Please use a smaller photo.'];
    }
    try {
        $src = @$loader($file['tmp_name']);
        if (!$src) {
            return [null, 'The photo could not be read. Please try another image.'];
        }
        if ($info[2] === IMAGETYPE_JPEG && function_exists('exif_read_data')) {      // honour the camera orientation
            $exif = @exif_read_data($file['tmp_name']);
            $deg = [3 => 180, 6 => -90, 8 => 90][$exif['Orientation'] ?? 1] ?? 0;
            if ($deg && function_exists('imagerotate')) {
                $rot = @imagerotate($src, $deg, 0);
                if ($rot) {
                    imagedestroy($src);
                    $src = $rot;
                }
            }
        }
        $sw = imagesx($src);
        $sh = imagesy($src);
        $side = min($sw, $sh);
        $sx = (int) (($sw - $side) / 2);
        $sy = (int) (($sh - $side) / 2);

        ttt_ensure_dir(TTT_REVIEW_PHOTO_DIR);
        $stem = 'r_' . bin2hex(random_bytes(8));
        foreach ([480 => '', 120 => '-s'] as $px => $suffix) {
            $dst = imagecreatetruecolor($px, $px);
            imagefill($dst, 0, 0, imagecolorallocate($dst, 255, 255, 255));          // PNG transparency -> white
            imagecopyresampled($dst, $src, 0, 0, $sx, $sy, $px, $px, $side, $side);
            $path = TTT_REVIEW_PHOTO_DIR . '/' . $stem . $suffix . '.jpg';
            $okWrite = imagejpeg($dst, $path, $px > 200 ? 86 : 80);
            imagedestroy($dst);
            if (!$okWrite) {
                imagedestroy($src);
                ttt_review_delete_photo_files($stem);
                return [null, 'The photo could not be saved. Please try again.'];
            }
            @chmod($path, 0644);
        }
        imagedestroy($src);
        return [$stem, null];
    } catch (Throwable $e) {
        error_log('[ttt-reviews] photo failed: ' . $e->getMessage());
        return [null, 'The photo could not be processed. Please try another image.'];
    }
}

function ttt_review_photo_valid(?string $stem): bool
{
    return is_string($stem) && (bool) preg_match('/^r_[a-f0-9]{16}$/', $stem);
}

function ttt_review_delete_photo_files(?string $stem): void
{
    if (!ttt_review_photo_valid($stem)) {
        return;
    }
    foreach (['', '-s'] as $suffix) {
        @unlink(TTT_REVIEW_PHOTO_DIR . '/' . $stem . $suffix . '.jpg');
    }
}

function ttt_review_photo_url(?string $stem, bool $small): ?string
{
    return ttt_review_photo_valid($stem) ? '/api/review-photo.php?f=' . $stem . ($small ? '&s=1' : '') : null;
}

/* ------------------------------------------------------------------ */
/*  Writing                                                            */
/* ------------------------------------------------------------------ */

function ttt_reviewer_find(PDO $pdo, string $userId): ?array
{
    $st = $pdo->prepare('SELECT * FROM reviewers WHERE id = ?');
    $st->execute([$userId]);
    return $st->fetch() ?: null;
}

/**
 * Who is writing: an account holder or a guest.
 *   ['id' => reviewer id, 'email' => '', 'verified' => 0|1, 'guest' => bool, 'hash' => guest cookie hash|null]
 */
function ttt_review_owner_user(array $user): array
{
    return ['id' => $user['id'], 'email' => (string) $user['email'], 'verified' => empty($user['email_verified_at']) ? 0 : 1,
            'guest' => false, 'hash' => null, 'name' => trim($user['first_name'] . ' ' . $user['last_name'])];
}

/** Looks a guest up by the hash of their cookie token. Returns the reviewer id or null. */
function ttt_review_guest_find(PDO $pdo, string $hash): ?string
{
    $st = $pdo->prepare('SELECT id FROM reviewers WHERE guest_hash = ?');
    $st->execute([$hash]);
    $id = $st->fetchColumn();
    return $id ? (string) $id : null;
}

/** true when ANOTHER reviewer already used this phone number for a review of this service. */
function ttt_review_phone_conflict(string $phone, string $service, string $ownerId): bool
{
    $st = ttt_reviews_db()->prepare('SELECT 1 FROM reviews r JOIN reviewers v ON v.id = r.reviewer_id WHERE v.phone_key = ? AND r.service = ? AND v.id <> ? LIMIT 1');
    $st->execute([ttt_review_phone_key($phone), $service, $ownerId]);
    return (bool) $st->fetchColumn();
}

/**
 * Creates or updates the owner's review for one service (and their reviewer profile).
 * $contact: ['phone' => ..., 'location' => ...].  $photo: null = keep, '' = remove, stem = replace.  Returns [review row, wasNew].
 */
function ttt_review_save(array $owner, string $displayName, array $contact, array $clean, ?string $photo): array
{
    $pdo = ttt_reviews_db();
    $now = ttt_review_now();
    $oldPhoto = null;
    $wasNew = false;
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $reviewer = ttt_reviewer_find($pdo, $owner['id']);
        if (!$reviewer) {
            $pdo->prepare('INSERT INTO reviewers (id, display_name, email, email_verified, photo, phone, phone_key, location, guest_hash, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
                ->execute([$owner['id'], $displayName, $owner['email'], $owner['verified'], $photo ?: null, $contact['phone'], ttt_review_phone_key($contact['phone']), $contact['location'], $owner['hash'], $now, $now]);
        } else {
            $oldPhoto = $reviewer['photo'];
            $newPhoto = $photo === null ? $reviewer['photo'] : ($photo === '' ? null : $photo);
            $pdo->prepare('UPDATE reviewers SET display_name = ?, email = ?, email_verified = ?, photo = ?, phone = ?, phone_key = ?, location = ?, updated_at = ? WHERE id = ?')
                ->execute([$displayName, $owner['email'], $owner['verified'], $newPhoto, $contact['phone'], ttt_review_phone_key($contact['phone']), $contact['location'], $now, $owner['id']]);
            if ($newPhoto === $oldPhoto) {
                $oldPhoto = null;                                   // nothing to clean up
            }
        }

        $st = $pdo->prepare('SELECT * FROM reviews WHERE reviewer_id = ? AND service = ?');
        $st->execute([$owner['id'], $clean['service']]);
        $existing = $st->fetch();
        if ($existing) {
            $pdo->prepare('UPDATE reviews SET rating = ?, title = ?, body = ?, updated_at = ? WHERE id = ?')
                ->execute([$clean['rating'], $clean['title'], $clean['body'], $now, $existing['id']]);
            $publicId = $existing['public_id'];
            ttt_review_log($pdo, $publicId, 'edited', $owner['guest'] ? 'guest' : 'user', 'Rating ' . $clean['rating']);
        } else {
            $wasNew = true;
            $publicId = ttt_review_new_id();
            $auto = $owner['guest'] ? TTT_REVIEWS_GUEST_AUTO_PUBLISH : TTT_REVIEWS_AUTO_PUBLISH;
            $status = $auto ? 'published' : 'pending';
            $pdo->prepare('INSERT INTO reviews (public_id, reviewer_id, service, rating, title, body, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
                ->execute([$publicId, $owner['id'], $clean['service'], $clean['rating'], $clean['title'], $clean['body'], $status, $now, $now]);
            ttt_review_log($pdo, $publicId, 'created', $owner['guest'] ? 'guest' : 'user', 'Rating ' . $clean['rating'] . ', ' . $status . ($owner['guest'] ? ', no account' : ''));
        }
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
    ttt_review_delete_photo_files($oldPhoto);
    return [ttt_review_get($publicId), $wasNew];
}

/** Deletes one review of its owner (account holder or guest). The reviewer profile (and photo) goes with their last review. */
function ttt_review_delete_own(string $userId, string $publicId): bool
{
    $pdo = ttt_reviews_db();
    $st = $pdo->prepare('SELECT id FROM reviews WHERE public_id = ? AND reviewer_id = ?');
    $st->execute([$publicId, $userId]);
    if (!$st->fetch()) {
        return false;
    }
    ttt_review_remove($pdo, $publicId, 'user');
    return true;
}

/** Removes a review + audit entry; drops the reviewer (and photo) when it was their last one. */
function ttt_review_remove(PDO $pdo, string $publicId, string $actor): bool
{
    $photo = null;
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $st = $pdo->prepare('SELECT reviewer_id, rating, service FROM reviews WHERE public_id = ?');
        $st->execute([$publicId]);
        $row = $st->fetch();
        if (!$row) {
            $pdo->exec('ROLLBACK');
            return false;
        }
        $pdo->prepare('DELETE FROM reviews WHERE public_id = ?')->execute([$publicId]);
        ttt_review_log($pdo, $publicId, 'deleted', $actor, $row['service'] . ', ' . $row['rating'] . ' stars');
        $left = $pdo->prepare('SELECT COUNT(*) FROM reviews WHERE reviewer_id = ?');
        $left->execute([$row['reviewer_id']]);
        if ((int) $left->fetchColumn() === 0) {
            $p = $pdo->prepare('SELECT photo FROM reviewers WHERE id = ?');
            $p->execute([$row['reviewer_id']]);
            $photo = $p->fetchColumn() ?: null;
            $pdo->prepare('DELETE FROM reviewers WHERE id = ?')->execute([$row['reviewer_id']]);
        }
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
    ttt_review_delete_photo_files($photo);
    return true;
}

/** Called when a user deletes their account: their reviews and photo go too. */
function ttt_reviews_delete_user(string $userId): void
{
    if (!ttt_reviews_available() || !is_file(TTT_REVIEWS_DB)) {
        return;
    }
    $pdo = ttt_reviews_db();
    $reviewer = ttt_reviewer_find($pdo, $userId);
    if (!$reviewer) {
        return;
    }
    $ids = $pdo->prepare('SELECT public_id FROM reviews WHERE reviewer_id = ?');
    $ids->execute([$userId]);
    foreach ($ids->fetchAll(PDO::FETCH_COLUMN) as $pid) {
        ttt_review_remove($pdo, (string) $pid, 'user');
    }
    // reviewer row is removed with the last review; this covers a reviewer without reviews
    $pdo->prepare('DELETE FROM reviewers WHERE id = ?')->execute([$userId]);
    ttt_review_delete_photo_files($reviewer['photo']);
}

/* ------------------------------------------------------------------ */
/*  Reading                                                            */
/* ------------------------------------------------------------------ */

const TTT_REVIEW_SELECT = 'SELECT r.*, v.display_name, v.email, v.email_verified, v.photo, v.phone, v.location, v.guest_hash, v.created_at AS reviewer_since
                           FROM reviews r JOIN reviewers v ON v.id = r.reviewer_id';

function ttt_review_get(string $publicId): ?array
{
    $st = ttt_reviews_db()->prepare(TTT_REVIEW_SELECT . ' WHERE r.public_id = ?');
    $st->execute([$publicId]);
    return $st->fetch() ?: null;
}

/** What visitors may see about a review (no e-mail, no phone number, no internal ids). */
function ttt_review_public(array $r): array
{
    return [
        'id'           => $r['public_id'],
        'name'         => $r['display_name'],
        'photo'        => ttt_review_photo_url($r['photo'], true),
        'photoLarge'   => ttt_review_photo_url($r['photo'], false),
        'rating'       => (int) $r['rating'],
        'title'        => $r['title'],
        'body'         => $r['body'],
        'service'      => $r['service'],
        'serviceLabel' => TTT_REVIEW_SERVICES[$r['service']] ?? '',
        'verified'     => true,                              // every posted review carries the "Verified" badge
        'location'     => (string) $r['location'],
        'date'         => $r['created_at'],
    ];
}

function ttt_reviews_summary(): array
{
    $rows = ttt_reviews_db()->query("SELECT rating, COUNT(*) AS n FROM reviews WHERE status = 'published' GROUP BY rating")->fetchAll();
    $dist = [5 => 0, 4 => 0, 3 => 0, 2 => 0, 1 => 0];
    $count = 0;
    $sum = 0;
    foreach ($rows as $row) {
        $dist[(int) $row['rating']] = (int) $row['n'];
        $count += (int) $row['n'];
        $sum += (int) $row['rating'] * (int) $row['n'];
    }
    return ['count' => $count, 'average' => $count ? round($sum / $count, 1) : 0, 'distribution' => $dist];
}

/** Published reviews, newest first. Filters: service, rating. Returns [rows(public), hasMore]. */
function ttt_reviews_list(int $limit, int $offset, string $service = '', int $rating = 0): array
{
    $where = ["r.status = 'published'"];
    $args = [];
    if (isset(TTT_REVIEW_SERVICES[$service])) {
        $where[] = 'r.service = ?';
        $args[] = $service;
    }
    if ($rating >= 1 && $rating <= 5) {
        $where[] = 'r.rating = ?';
        $args[] = $rating;
    }
    $sql = TTT_REVIEW_SELECT . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY r.created_at DESC, r.id DESC LIMIT ' . ($limit + 1) . ' OFFSET ' . max(0, $offset);
    $st = ttt_reviews_db()->prepare($sql);
    $st->execute($args);
    $rows = $st->fetchAll();
    $more = count($rows) > $limit;
    $rows = array_slice($rows, 0, $limit);
    return [array_map('ttt_review_public', $rows), $more];
}

/** The reviewer behind a published review, with all of their published reviews (for the pop-up). */
function ttt_reviews_person(string $publicId): ?array
{
    $pdo = ttt_reviews_db();
    $st = $pdo->prepare("SELECT reviewer_id FROM reviews WHERE public_id = ? AND status = 'published'");
    $st->execute([$publicId]);
    $rid = $st->fetchColumn();
    if (!$rid) {
        return null;
    }
    $st = $pdo->prepare(TTT_REVIEW_SELECT . " WHERE r.reviewer_id = ? AND r.status = 'published' ORDER BY r.created_at DESC, r.id DESC");
    $st->execute([$rid]);
    $rows = $st->fetchAll();
    if (!$rows) {
        return null;
    }
    $sum = array_sum(array_map('intval', array_column($rows, 'rating')));
    return [
        'name'       => $rows[0]['display_name'],
        'photo'      => ttt_review_photo_url($rows[0]['photo'], true),
        'photoLarge' => ttt_review_photo_url($rows[0]['photo'], false),
        'verified'   => true,
        'location'   => (string) $rows[0]['location'],
        'since'      => $rows[0]['reviewer_since'],
        'count'      => count($rows),
        'average'    => round($sum / count($rows), 1),
        'reviews'    => array_map('ttt_review_public', $rows),
    ];
}

/** The owner's own reviews (any status) + saved profile, for the review form. $ownerId '' = a guest with no reviews yet. */
function ttt_reviews_mine(string $ownerId, string $defaultName = ''): array
{
    $pdo = ttt_reviews_db();
    $reviewer = $ownerId !== '' ? ttt_reviewer_find($pdo, $ownerId) : null;
    $mine = [];
    if ($reviewer) {
        $st = $pdo->prepare(TTT_REVIEW_SELECT . ' WHERE r.reviewer_id = ? ORDER BY r.created_at DESC');
        $st->execute([$ownerId]);
        foreach ($st->fetchAll() as $r) {
            $mine[] = ttt_review_public($r) + ['status' => $r['status']];
        }
    }
    return [
        'profile' => [
            'displayName' => $reviewer['display_name'] ?? $defaultName,
            'phone'       => $reviewer['phone'] ?? '',
            'location'    => $reviewer['location'] ?? '',
            'photo'       => $reviewer ? ttt_review_photo_url($reviewer['photo'], false) : null,
        ],
        'reviews' => $mine,
    ];
}

/* ------------------------------------------------------------------ */
/*  Admin                                                              */
/* ------------------------------------------------------------------ */

function ttt_review_admin_row(array $r): array
{
    return [
        'id'           => $r['public_id'],
        'name'         => $r['display_name'],
        'email'        => $r['email'],
        'phone'        => (string) $r['phone'],
        'location'     => (string) $r['location'],
        'guest'        => $r['guest_hash'] !== null && $r['guest_hash'] !== '',
        'verified'     => (bool) $r['email_verified'],
        'photo'        => ttt_review_photo_url($r['photo'], true),
        'photoLarge'   => ttt_review_photo_url($r['photo'], false),
        'rating'       => (int) $r['rating'],
        'title'        => $r['title'],
        'body'         => $r['body'],
        'service'      => $r['service'],
        'serviceLabel' => TTT_REVIEW_SERVICES[$r['service']] ?? $r['service'],
        'status'       => $r['status'],
        'adminNote'    => $r['admin_note'],
        'editedByAdmin' => (bool) $r['edited_by_admin'],
        'createdAt'    => $r['created_at'],
        'updatedAt'    => $r['updated_at'],
        'reviewerSince' => $r['reviewer_since'],
        'reviewerReviews' => isset($r['reviewer_reviews']) ? (int) $r['reviewer_reviews'] : null,
    ];
}

function ttt_reviews_admin_list(): array
{
    $pdo = ttt_reviews_db();
    $rows = $pdo->query('SELECT r.*, v.display_name, v.email, v.email_verified, v.photo, v.phone, v.location, v.guest_hash, v.created_at AS reviewer_since,
                                (SELECT COUNT(*) FROM reviews x WHERE x.reviewer_id = r.reviewer_id) AS reviewer_reviews
                         FROM reviews r JOIN reviewers v ON v.id = r.reviewer_id ORDER BY r.created_at DESC, r.id DESC')->fetchAll();
    $stats = ['total' => count($rows), 'published' => 0, 'pending' => 0, 'hidden' => 0, 'average' => 0, 'week' => 0];
    $sum = 0;
    $weekAgo = gmdate('Y-m-d\TH:i:s\Z', time() - 7 * 86400);
    foreach ($rows as $r) {
        $stats[$r['status']]++;
        if ($r['status'] === 'published') {
            $sum += (int) $r['rating'];
        }
        if ($r['created_at'] >= $weekAgo) {
            $stats['week']++;
        }
    }
    $stats['average'] = $stats['published'] ? round($sum / $stats['published'], 1) : 0;
    return ['reviews' => array_map('ttt_review_admin_row', $rows), 'stats' => $stats];
}

function ttt_review_admin_log(string $publicId): array
{
    $st = ttt_reviews_db()->prepare('SELECT action, actor, detail, created_at FROM review_log WHERE review_public_id = ? ORDER BY id DESC LIMIT 30');
    $st->execute([$publicId]);
    return $st->fetchAll();
}

function ttt_review_admin_set_status(string $publicId, string $status): bool
{
    if (!isset(TTT_REVIEW_STATUSES[$status])) {
        return false;
    }
    $pdo = ttt_reviews_db();
    $st = $pdo->prepare('UPDATE reviews SET status = ?, updated_at = updated_at WHERE public_id = ?');
    $st->execute([$status, $publicId]);
    if (!$st->rowCount()) {
        return false;
    }
    ttt_review_log($pdo, $publicId, 'status:' . $status, 'admin');
    return true;
}

/**
 * Admin edit. $in: name, location, rating, service, title, body, status, adminNote, removePhoto.
 * Returns [row|null, errors].
 */
function ttt_review_admin_update(string $publicId, array $in): array
{
    $pdo = ttt_reviews_db();
    $cur = ttt_review_get($publicId);
    if (!$cur) {
        return [null, ['_' => 'Review not found. It may have been deleted.']];
    }
    [$clean, $errors] = ttt_review_validate($in, 5);
    $name = '';
    if ($m = ttt_review_clean_name(is_string($in['name'] ?? null) ? $in['name'] : '', $name)) {
        $errors['name'] = $m;
    }
    $location = '';
    if ($m = ttt_review_clean_location(is_string($in['location'] ?? null) ? $in['location'] : '', $location, false)) {
        $errors['location'] = $m;
    }
    $status = is_string($in['status'] ?? null) ? $in['status'] : '';
    if (!isset(TTT_REVIEW_STATUSES[$status])) {
        $errors['status'] = 'Choose a valid status.';
    }
    $note = mb_substr(ttt_clean_text(is_string($in['adminNote'] ?? null) ? $in['adminNote'] : '', true), 0, 500, 'UTF-8');
    if ($errors) {
        return [null, $errors];
    }
    $removePhoto = !empty($in['removePhoto']);
    $oldPhoto = null;
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        if ($clean['service'] !== $cur['service']) {
            $dup = $pdo->prepare('SELECT 1 FROM reviews WHERE reviewer_id = ? AND service = ? AND id <> ?');
            $dup->execute([$cur['reviewer_id'], $clean['service'], $cur['id']]);
            if ($dup->fetch()) {
                $pdo->exec('ROLLBACK');
                return [null, ['service' => 'This person already has a review for that service.']];
            }
        }
        $changed = [];
        foreach (['rating', 'service', 'title', 'body'] as $k) {
            if ((string) $cur[$k] !== (string) $clean[$k]) {
                $changed[] = $k;
            }
        }
        if ($name !== $cur['display_name']) {
            $changed[] = 'name';
        }
        if ($location !== (string) $cur['location']) {
            $changed[] = 'location';
        }
        $edited = $changed && array_diff($changed, ['name', 'location']) ? 1 : (int) $cur['edited_by_admin'];
        $pdo->prepare('UPDATE reviews SET rating = ?, service = ?, title = ?, body = ?, status = ?, admin_note = ?, edited_by_admin = ?, updated_at = ? WHERE id = ?')
            ->execute([$clean['rating'], $clean['service'], $clean['title'], $clean['body'], $status, $note, $edited, ttt_review_now(), $cur['id']]);
        $newPhoto = $removePhoto ? null : $cur['photo'];
        if ($removePhoto && $cur['photo']) {
            $oldPhoto = $cur['photo'];
            $changed[] = 'photo removed';
        }
        $pdo->prepare('UPDATE reviewers SET display_name = ?, location = ?, photo = ?, updated_at = ? WHERE id = ?')
            ->execute([$name, $location, $newPhoto, ttt_review_now(), $cur['reviewer_id']]);
        if ($status !== $cur['status']) {
            $changed[] = 'status ' . $cur['status'] . ' -> ' . $status;
        }
        ttt_review_log($pdo, $publicId, 'edited', 'admin', $changed ? implode(', ', $changed) : 'saved without changes');
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
    ttt_review_delete_photo_files($oldPhoto);
    return [ttt_review_get($publicId), []];
}
