<?php
/**
 * Training registration form: the ONLY place where its fields are defined.
 *
 * The same list drives:
 *   - the form rendered on /training/   (via api/form-schema.php + assets/ttt-forms.js)
 *   - server-side validation            (api/submit.php)
 *   - the admin table + detail view     (admin/)
 *
 * To add a field, add one entry to 'fields'. Supported types:
 *   text, email, tel, number, date, textarea, select, radio, photo
 * Common keys: name (unique, a-z0-9_), label, required, placeholder, help,
 *              width ('half' | 'full'), max (max length / max number), min,
 *              options (select/radio), rows (textarea), max_mb (photo)
 */
defined('TTT_APP') || exit;

return [
    'title'           => 'Training Registration',
    'admin_tab'       => 'Training Submissions',   // sidebar label in /admin/
    'order'           => 10,                       // sidebar position
    'id_prefix'       => 'TRN',                    // submission ids look like TRN-261211-4F9A2C
    'photo_dir'       => 'training-photos',        // storage/uploads/training-photos/
    'name_field'      => 'full_name',              // shown as "Name" in the admin table
    'table_fields'    => ['phone'],                // extra columns in the admin table
    'submit_label'    => 'Submit Registration',
    'success_message' => 'Thank you! Your registration has been received. Our team will contact you soon.',

    'fields' => [
        [
            'name'     => 'photo',
            'type'     => 'photo',
            'label'    => 'Personal Photo',
            'required' => true,
            'max_mb'   => 5,
            'accept'   => 'image/jpeg,image/png,image/webp',
            'help'     => 'A clear, recent photo of your face. JPG, PNG or WEBP, up to 5 MB.',
            'width'    => 'full',
        ],
        [
            'name'        => 'full_name',
            'type'        => 'text',
            'label'       => 'Full Name',
            'required'    => true,
            'max'         => 100,
            'placeholder' => 'Your full name',
            'width'       => 'full',
        ],
        [
            'name'        => 'phone',
            'type'        => 'tel',
            'label'       => 'Phone / WhatsApp',
            'required'    => true,
            'max'         => 20,
            'placeholder' => '+92 300 000 0000',
            'width'       => 'half',
        ],
        [
            'name'        => 'email',
            'type'        => 'email',
            'label'       => 'Email',
            'required'    => false,
            'max'         => 120,
            'placeholder' => 'you@example.com',
            'width'       => 'half',
        ],
    ],
];
