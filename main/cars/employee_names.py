def get_employee_middle_name(user):
    profile = getattr(user, 'employee_profile', None)
    if not profile or not profile.has_middle_name:
        return ''
    return (profile.middle_name or '').strip()


def format_employee_full_name(user):
    return ' '.join(
        part
        for part in (
            (user.last_name or '').strip(),
            (user.first_name or '').strip(),
            get_employee_middle_name(user),
        )
        if part
    )


def format_employee_short_name(user):
    last_name = (user.last_name or '').strip()
    if not last_name:
        return format_employee_full_name(user)

    initials = ''.join(
        f'{part[0].upper()}.'
        for part in (
            (user.first_name or '').strip(),
            get_employee_middle_name(user),
        )
        if part
    )
    return ' '.join(
        part
        for part in (last_name, initials)
        if part
    )
