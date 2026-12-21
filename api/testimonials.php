<?php
/**
 * Public endpoint: student testimonial videos from the YouTube playlist.
 *
 *   GET /api/testimonials.php            -> {"ok":true,"videos":[...],"playlist":"...","source":"live|cache|snapshot"}
 *
 * The playlist's public RSS feed is fetched, cleaned and cached for TTT_YT_CACHE_TTL seconds
 * (storage/cache/testimonials.json). If YouTube cannot be reached the last cache is served,
 * and if there is no cache at all the committed snapshot data/testimonials-snapshot.json is used.
 * New videos added to the playlist therefore show up automatically.
 */

require __DIR__ . '/lib/bootstrap.php';

const TTT_YT_PLAYLIST  = 'PLZPYfGkdoEEk';
const TTT_YT_CHANNEL   = 'https://www.youtube.com/@waheedchinawala';
const TTT_YT_CACHE_TTL = 1800; // 30 minutes

/** Playlist videos that must NOT be shown on the website. */
const TTT_YT_EXCLUDE = ['NFBsyJtBbe4'];


if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
    ttt_json(['ok' => false, 'error' => 'Method not allowed'], 405);
}

$cacheDir  = TTT_STORAGE . '/cache';
$cacheFile = $cacheDir . '/testimonials.json';
$snapshot  = TTT_ROOT . '/data/testimonials-snapshot.json';
$extraFile = TTT_ROOT . '/data/testimonials-extra.json'; // hand-picked videos that are not in the playlist

function tm_read_json(string $file): ?array
{
    if (!is_file($file)) {
        return null;
    }
    $d = json_decode((string) @file_get_contents($file), true);
    return is_array($d) && !empty($d['videos']) ? $d : null;
}

/** Apply the exclude list, add the hand-picked extra videos and sort newest first. */
function tm_finalize(array $data, string $extraFile): array
{
    $videos = array_values(array_filter($data['videos'] ?? [], function ($v) {
        return !in_array($v['id'] ?? '', TTT_YT_EXCLUDE, true);
    }));
    $have  = array_column($videos, 'id');
    $extra = json_decode((string) @file_get_contents($extraFile), true);
    foreach ((is_array($extra) ? ($extra['videos'] ?? []) : []) as $v) {
        if (isset($v['id']) && !in_array($v['id'], $have, true) && !in_array($v['id'], TTT_YT_EXCLUDE, true)) {
            $videos[] = $v;
        }
    }
    usort($videos, function ($a, $b) {
        return strcmp((string) ($b['published'] ?? ''), (string) ($a['published'] ?? ''));
    });
    $data['videos'] = $videos;
    return $data;
}

function tm_http_get(string $url): ?string
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT        => 8,
            CURLOPT_USERAGENT      => 'Mozilla/5.0 (compatible; TTTWebsite/1.0)',
            CURLOPT_ENCODING       => '',
        ]);
        $body = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return ($body !== false && $code === 200) ? (string) $body : null;
    }
    $ctx  = stream_context_create(['http' => ['timeout' => 8, 'user_agent' => 'Mozilla/5.0 (compatible; TTTWebsite/1.0)']]);
    $body = @file_get_contents($url, false, $ctx);
    return $body === false ? null : (string) $body;
}

/** Cut the description at the first "promo" line (contact block, subscribe line, hashtags ...). */
function tm_clean_description(string $text): string
{
    $text  = str_replace(["\r\n", "\r"], "\n", $text);
    $lines = explode("\n", $text);
    $out   = [];
    $stop  = '/^\s*(?:[\x{1F4DA}\x{1F4DE}\x{1F310}\x{1F4E7}\x{1F393}\x{1F44D}\x{1F514}\x{1F4CD}\x{1F449}\x{1F4F1}\x{260E}\x{2709}]|#|follow\b|subscribe\b|want to learn\b|contact\b|join our\b|like\s*\|)/iu';
    foreach ($lines as $line) {
        if (preg_match($stop, $line)) {
            break;
        }
        $out[] = rtrim($line);
    }
    $clean = trim(implode("\n", $out));
    $clean = preg_replace('/\*([^*\n]+)\*/u', '$1', $clean);   // *bold* markers
    $clean = preg_replace("/\n{3,}/", "\n\n", $clean);
    $clean = preg_replace('/\[[^\]]*(insert|your)[^\]]*\]/iu', '', $clean); // leftover template placeholders
    return trim($clean);
}

function tm_excerpt(string $clean, int $max = 150): string
{
    $first = trim(preg_split("/\n\s*\n/", $clean)[0] ?? '');
    $first = trim(preg_replace('/\s+/u', ' ', $first));
    if (mb_strlen($first, 'UTF-8') <= $max) {
        return $first;
    }
    $cut = mb_substr($first, 0, $max, 'UTF-8');
    $sp  = mb_strrpos($cut, ' ', 0, 'UTF-8');
    if ($sp !== false && $sp > $max * 0.6) {
        $cut = mb_substr($cut, 0, $sp, 'UTF-8');
    }
    return rtrim($cut, " ,.;:-") . '…';
}

function tm_short_title(string $title): string
{
    $parts = preg_split('/\s+\|\s+/u', $title);
    $short = trim($parts[0] ?? $title);
    return $short !== '' ? $short : $title;
}

function tm_parse_feed(string $xml): array
{
    $prev = libxml_use_internal_errors(true);
    $doc  = simplexml_load_string($xml);
    libxml_use_internal_errors($prev);
    if (!$doc) {
        return [];
    }
    $videos = [];
    foreach ($doc->entry as $e) {
        $yt = $e->children('http://www.youtube.com/xml/schemas/2015');
        $id = (string) $yt->videoId;
        if (!preg_match('/^[A-Za-z0-9_-]{11}$/', $id)) {
            continue;
        }
        $media = $e->children('http://search.yahoo.com/mrss/');
        $group = $media->group;
        $desc  = (string) $group->description;
        $stats = $group->community->statistics ?? null;
        $views = $stats ? (int) $stats->attributes()['views'] : 0;
        $href  = '';
        foreach ($e->link as $l) {
            $href = (string) $l['href'];
            break;
        }
        $clean = tm_clean_description($desc);
        $title = trim((string) $e->title);
        $videos[] = [
            'id'          => $id,
            'title'       => $title,
            'shortTitle'  => tm_short_title($title),
            'description' => $clean,
            'excerpt'     => tm_excerpt($clean),
            'published'   => substr((string) $e->published, 0, 10),
            'views'       => $views,
            'vertical'    => strpos($href, '/shorts/') !== false,
        ];
    }
    return $videos;
}

/* ---- 1. fresh cache ---- */
$cached = tm_read_json($cacheFile);
if ($cached && (time() - (int) ($cached['fetched'] ?? 0)) < TTT_YT_CACHE_TTL) {
    $cached['source'] = 'cache';
    ttt_json(['ok' => true] + tm_finalize($cached, $extraFile));
}

/* ---- 2. live fetch ---- */
$xml = tm_http_get('https://www.youtube.com/feeds/videos.xml?playlist_id=' . TTT_YT_PLAYLIST);
if ($xml !== null) {
    $videos = tm_parse_feed($xml);
    if ($videos) {
        $data = [
            'playlist' => 'https://www.youtube.com/playlist?list=' . TTT_YT_PLAYLIST,
            'channel'  => TTT_YT_CHANNEL,
            'fetched'  => time(),
            'videos'   => $videos,
        ];
        try {
            ttt_ensure_dir($cacheDir);
            @file_put_contents($cacheFile, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
        } catch (Throwable $e) {
            // cache is optional - ignore
        }
        $data['source'] = 'live';
        ttt_json(['ok' => true] + tm_finalize($data, $extraFile));
    }
}

/* ---- 3. stale cache, then committed snapshot ---- */
if ($cached) {
    $cached['source'] = 'stale-cache';
    ttt_json(['ok' => true] + tm_finalize($cached, $extraFile));
}
$snap = tm_read_json($snapshot);
if ($snap) {
    $snap['source'] = 'snapshot';
    ttt_json(['ok' => true] + tm_finalize($snap, $extraFile));
}

ttt_json(['ok' => false, 'error' => 'Testimonials are temporarily unavailable.'], 503);
