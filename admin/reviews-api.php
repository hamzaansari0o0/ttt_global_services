<?php
/**
 * /admin/reviews-api.php  -  session-protected endpoint for the Reviews tab of the dashboard.
 *   GET  ?action=list                                          -> {reviews[], stats, services, statuses}
 *   GET  ?action=log&id=rv_...                                 -> {log[]}
 *   POST ?action=status  id, status(published|pending|hidden)  header: X-CSRF-Token
 *   POST ?action=update  id, name, location, rating, service, title, body, status, adminNote, removePhoto
 *   POST ?action=delete  id
 */
require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/auth.php';
require dirname(__DIR__) . '/api/lib/reviews.php';

admin_security_headers();

if (!admin_is_logged_in()) {
    ttt_json(['ok' => false, 'message' => 'Your session has expired. Please sign in again.', 'login' => true], 401);
}
if (!ttt_reviews_available()) {
    ttt_json(['ok' => false, 'message' => 'The SQLite extension (pdo_sqlite) is not enabled on this server, so reviews cannot be stored. Enable it in the hosting PHP settings.'], 503);
}

function rva_require_post(): void
{
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        ttt_json(['ok' => false, 'message' => 'Method not allowed.'], 405);
    }
    if (!admin_check_csrf($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) {
        ttt_json(['ok' => false, 'message' => 'Security token expired. Please reload the page.'], 403);
    }
}

function rva_id(): string
{
    $id = (string) ($_POST['id'] ?? $_GET['id'] ?? '');
    if (!preg_match('/^rv_[a-f0-9]{12}$/', $id)) {
        ttt_json(['ok' => false, 'message' => 'Review not found.'], 404);
    }
    return $id;
}

$action = (string) ($_GET['action'] ?? '');

try {
    switch ($action) {
        case 'list':
            ttt_json(['ok' => true, 'services' => TTT_REVIEW_SERVICES, 'statuses' => TTT_REVIEW_STATUSES,
                      'autoPublish' => TTT_REVIEWS_AUTO_PUBLISH] + ttt_reviews_admin_list());

        case 'log':
            ttt_json(['ok' => true, 'log' => ttt_review_admin_log(rva_id())]);

        case 'status':
            rva_require_post();
            if (!ttt_review_admin_set_status(rva_id(), (string) ($_POST['status'] ?? ''))) {
                ttt_json(['ok' => false, 'message' => 'Review not found or invalid status.'], 404);
            }
            ttt_json(['ok' => true, 'message' => 'Status updated.']);

        case 'update':
            rva_require_post();
            [$row, $errors] = ttt_review_admin_update(rva_id(), $_POST);
            if (!$row) {
                $notFound = isset($errors['_']);
                ttt_json(['ok' => false, 'message' => $notFound ? $errors['_'] : 'Please correct the highlighted fields.',
                          'errors' => $notFound ? null : $errors], $notFound ? 404 : 422);
            }
            ttt_json(['ok' => true, 'message' => 'Changes saved.', 'review' => ttt_review_admin_row($row)]);

        case 'delete':
            rva_require_post();
            if (!ttt_review_remove(ttt_reviews_db(), rva_id(), 'admin')) {
                ttt_json(['ok' => false, 'message' => 'Review not found. It may have been deleted already.'], 404);
            }
            ttt_json(['ok' => true, 'message' => 'Review deleted.']);

        default:
            ttt_json(['ok' => false, 'message' => 'Unknown action.'], 400);
    }
} catch (Throwable $e) {
    error_log('[ttt-reviews-admin] ' . $action . ' failed: ' . $e->getMessage());
    ttt_json(['ok' => false, 'message' => 'Something went wrong on the server. Please try again.'], 500);
}
