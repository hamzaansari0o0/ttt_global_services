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
 *   text, email, tel, number, date, textarea, select, radio, checkbox, photo, file
 * Common keys: name (unique, a-z0-9_), label, required, placeholder, help,
 *              width ('half' | 'full'), max (max length / max number), min,
 *              section (heading shown above this field)
 *   radio/select/checkbox: options, other (true = adds "Other" with a text box,
 *                          stored as <name>_other)
 *   date:     past (true = must be before today)
 *   text:     format ('cnic' = 13 digits, saved as 12345-1234567-1)
 *   tel:      whatsapp (true = admin shows a WhatsApp chat link)
 *   photo:    max_mb, accept, dir (folder in storage/uploads/)
 *   file:     max_mb, accept, extensions (pdf, jpg, png, webp, doc, docx), dir
 */
defined('TTT_APP') || exit;

return [
    'title'           => 'TTT Student Registration Form',
    'subtitle'        => 'Enter all the required details for registration of the course.',
    'admin_tab'       => 'Training Submissions',   // sidebar label in /admin/
    'order'           => 10,                       // sidebar position
    'id_prefix'       => 'TRN',                    // submission ids look like TRN-261211-4F9A2C
    'photo_dir'       => 'training-photos',        // default upload folder: storage/uploads/training-photos/
    'name_field'      => 'full_name',              // shown as "Name" in the admin table
    // admin table columns after Photo + Name (a list of field names = stacked in one cell)
    'table_columns'   => [
        ['label' => 'Phone / WhatsApp', 'fields' => ['phone', 'whatsapp']],
        ['label' => 'Preferred Course', 'fields' => ['course']],
        ['label' => 'Class Mode',       'fields' => ['class_mode']],
    ],
    'filter_fields'   => ['course', 'class_mode'], // dropdown filters above the admin table
    'submit_label'    => 'Submit Registration',
    'success_message' => 'Thank you! Your registration has been received. Our team will contact you soon.',

    'fields' => [
        // ---------- Personal details ----------
        [
            'name'     => 'photo',
            'type'     => 'photo',
            'label'    => 'Personal Photo',
            'section'  => 'Personal Details',
            'required' => true,
            'max_mb'   => 5,
            'accept'   => 'image/jpeg,image/png,image/webp',
            'dir'      => 'training-photos',
            'help'     => 'A clear, recent photo of your face. JPG, PNG or WEBP, up to 5 MB.',
            'width'    => 'full',
        ],
        [
            'name'        => 'full_name',
            'type'        => 'text',
            'label'       => 'Name',
            'required'    => true,
            'max'         => 100,
            'placeholder' => 'Your full name',
            'width'       => 'full',
        ],
        [
            'name'        => 'guardian_name',
            'type'        => 'text',
            'label'       => 'Guardian Name',
            'required'    => true,
            'max'         => 100,
            'placeholder' => 'Father / guardian name',
            'width'       => 'half',
        ],
        [
            'name'     => 'dob',
            'type'     => 'date',
            'label'    => 'Date of Birth',
            'required' => true,
            'past'     => true,
            'width'    => 'half',
        ],

        // ---------- Contact numbers ----------
        [
            'name'        => 'phone',
            'type'        => 'tel',
            'label'       => 'Phone Number',
            'section'     => 'Contact Numbers',
            'required'    => true,
            'max'         => 20,
            'placeholder' => '+92 300 0000000',
            'width'       => 'half',
        ],
        [
            'name'        => 'whatsapp',
            'type'        => 'tel',
            'label'       => 'WhatsApp Number',
            'required'    => true,
            'whatsapp'    => true,
            'max'         => 20,
            'placeholder' => '+92 300 0000000',
            'width'       => 'half',
        ],
        [
            'name'        => 'guardian_phone',
            'type'        => 'tel',
            'label'       => 'Guardian Number',
            'required'    => true,
            'max'         => 20,
            'placeholder' => '+92 300 0000000',
            'width'       => 'half',
        ],
        [
            'name'        => 'emergency_contact',
            'type'        => 'tel',
            'label'       => 'Emergency Contact',
            'required'    => true,
            'max'         => 20,
            'placeholder' => '+92 300 0000000',
            'width'       => 'half',
        ],

        // ---------- Address & identity ----------
        [
            'name'        => 'address',
            'type'        => 'textarea',
            'label'       => 'Permanent Address',
            'section'     => 'Address & Identity',
            'required'    => true,
            'max'         => 500,
            'rows'        => 3,
            'placeholder' => 'House, street, area, city',
            'width'       => 'full',
        ],
        [
            'name'        => 'cnic',
            'type'        => 'text',
            'label'       => 'CNIC',
            'required'    => true,
            'format'      => 'cnic',
            'max'         => 15,
            'placeholder' => '12345-1234567-1',
            'help'        => 'Your 13-digit CNIC number, e.g. 12345-1234567-1.',
            'width'       => 'full',
        ],
        [
            'name'       => 'b_form',
            'type'       => 'file',
            'label'      => 'B Form',
            'required'   => false,
            'max_mb'     => 10,
            'extensions' => ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'doc', 'docx'],
            'accept'     => '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,application/pdf,image/jpeg,image/png,image/webp,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'dir'        => 'training-bforms',
            'help'       => 'Optional. One file: PDF, JPG, PNG, WEBP, DOC or DOCX, up to 10 MB.',
            'width'      => 'full',
        ],

        // ---------- Course preferences ----------
        [
            'name'     => 'course',
            'type'     => 'radio',
            'label'    => 'Preferred Course',
            'section'  => 'Course Preferences',
            'required' => true,
            'options'  => ['Basic Chinese', 'Youth Chinese Test', 'Business Chinese Test',
                           'HSK 1', 'HSK 2', 'HSK 3', 'HSK 4', 'HSK 5', 'HSK 6'],
            'other'    => true,
            'other_placeholder' => 'Please specify the course',
            'width'    => 'full',
        ],
        [
            'name'     => 'skills',
            'type'     => 'checkbox',
            'label'    => 'Skills Interested',
            'required' => true,
            'options'  => ['Speaking', 'Writing', 'Listening', 'Reading', 'Grammar'],
            'other'    => true,
            'other_placeholder' => 'Please specify the skill',
            'help'     => 'Select all that apply.',
            'width'    => 'full',
        ],
        [
            'name'     => 'time_slot',
            'type'     => 'radio',
            'label'    => 'Preferred Time Slot',
            'required' => true,
            'options'  => ['Morning (8:00 AM - 11:00 AM)', 'Evening (7:00 PM - 10:00 PM)'],
            'other'    => true,
            'other_placeholder' => 'Please specify your preferred time',
            'width'    => 'full',
        ],
        [
            'name'     => 'class_mode',
            'type'     => 'radio',
            'label'    => 'Class Preferred Mode',
            'required' => true,
            'options'  => ['Online', 'Physical'],
            'width'    => 'full',
        ],
        [
            'name'        => 'queries',
            'type'        => 'textarea',
            'label'       => 'Any Further Queries',
            'required'    => false,
            'max'         => 1000,
            'rows'        => 3,
            'placeholder' => 'Anything you would like to ask or tell us (optional)',
            'width'       => 'full',
        ],
    ],
];
