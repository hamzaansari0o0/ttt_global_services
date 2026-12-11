<?php
/**
 * GET /api/form-schema.php?form=training
 * Returns the public part of a form schema so the website can render the form.
 */
require __DIR__ . '/lib/bootstrap.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    ttt_json(['ok' => false, 'message' => 'Method not allowed.'], 405);
}
$form = ttt_load_form((string) ($_GET['form'] ?? ''));
if (!$form) {
    ttt_json(['ok' => false, 'message' => 'Form not found.'], 404);
}
ttt_json(['ok' => true, 'form' => ttt_public_schema($form)]);
