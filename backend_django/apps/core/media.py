import re

MAX_IMAGE_URI_LENGTH = 2_200_000
DATA_IMAGE_RE = re.compile(
    r'^data:image/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$',
    re.IGNORECASE,
)


def validate_image_url(raw: object) -> str:
    """Validate and normalize an image URL or base64 data URI."""
    if raw is None:
        return ''
    val = str(raw).strip()
    if not val:
        return ''
    if len(val) > MAX_IMAGE_URI_LENGTH:
        raise ValueError('Image trop volumineuse (limite 1.5 Mo).')
    lower = val.lower()
    if lower.startswith(('http://', 'https://')):
        return val
    if val.startswith('/') and not val.startswith('//'):
        return val
    if DATA_IMAGE_RE.match(val):
        return val
    raise ValueError('Format ou URL image non autorisé (PNG, JPG, WEBP, GIF ou URL HTTP/HTTPS uniquement).')
