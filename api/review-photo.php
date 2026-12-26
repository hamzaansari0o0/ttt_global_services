<?php
/**
 * Serves a reviewer's profile photo:  /api/review-photo.php?f=r_<16 hex>[&s=1]   (s=1 -> 120px thumbnail, default 480px)
 * File names are random and change whenever a photo is replaced, so the answer can be cached for a year.
 */
require __DIR__ . '/lib/bootstrap.php';

$stem = (string) ($_GET['f'] ?? '');
if (!preg_match('/^r_[a-f0-9]{16}$/', $stem)) {
    http_response_code(404);
    exit('Not found');
}
$path = TTT_UPLOAD_DIR . '/review-photos/' . $stem . (isset($_GET['s']) ? '-s' : '') . '.jpg';
if (!is_file($path)) {
    http_response_code(404);
    exit('Not found');
}
$etag = '"' . md5($stem . filemtime($path) . filesize($path)) . '"';
header('Content-Type: image/jpeg');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; sandbox");
header('Cache-Control: public, max-age=31536000, immutable');
header('Expires: ' . gmdate('D, d M Y H:i:s', time() + 31536000) . ' GMT');
header('ETag: ' . $etag);
if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) {
    http_response_code(304);
    exit;
}
header('Content-Length: ' . filesize($path));
readfile($path);
