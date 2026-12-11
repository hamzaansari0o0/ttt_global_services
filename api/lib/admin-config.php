<?php
/**
 * Admin panel credentials. The password is stored ONLY as a bcrypt hash.
 * To change the password, replace ADMIN_PASSWORD_HASH with the output of:
 *   php -r 'echo password_hash("NEW-PASSWORD", PASSWORD_BCRYPT, ["cost"=>12]);'
 */
defined('TTT_APP') || exit;

const ADMIN_USERNAME      = 'tttglobalservice';
const ADMIN_PASSWORD_HASH = '$2y$12$8kBGM5M1AFKwkklwxc.vY.qgnHsjUFIzANVd.yZZE0yEzbI6TDkIe';

const ADMIN_IDLE_TIMEOUT  = 30 * 60;       // log out after 30 minutes without activity
const ADMIN_MAX_LIFETIME  = 8 * 60 * 60;   // always log out after 8 hours
const ADMIN_MAX_ATTEMPTS  = 5;             // failed logins allowed per IP ...
const ADMIN_LOCK_WINDOW   = 15 * 60;       // ... within 15 minutes
