"""What Odyssey Pro reports when it won't, or can't, make something."""


class Refused(Exception):
    """A request Odyssey Pro won't or can't make: `code` is for programs, `message` for people."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message
