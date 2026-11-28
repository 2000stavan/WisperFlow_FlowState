"""Teacher accounts: sign up, sign in, sign out, who am I."""

from fastapi import APIRouter, Request, Response

from ..deps import (
    TEACHER_COOKIE,
    TEACHER_TTL_HOURS,
    ApiError,
    State,
    StoreDep,
    TeacherDep,
    client_ip,
    cookie_options,
    rate_limit,
)
from ..schemas import LoginRequest, Ok, SignupRequest, Teacher
from ..security import hash_password, verify_password
from ..services.store import teacher_model

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup", status_code=201)
async def signup(body: SignupRequest, request: Request, response: Response, state: State, store: StoreDep) -> Teacher:
    rate_limit(state.public_limiter, f"signup:{client_ip(request)}")
    if await store.teacher_by_email(body.email):
        raise ApiError(409, "An account with this email already exists. Sign in instead.")
    row = await store.create_teacher(body.name, body.email, body.school or None, hash_password(body.password))
    token = await store.create_token("teacher", row.id, TEACHER_TTL_HOURS)
    response.set_cookie(TEACHER_COOKIE, token, **cookie_options(state.settings, TEACHER_TTL_HOURS))
    return teacher_model(row)


@router.post("/login")
async def login(body: LoginRequest, request: Request, response: Response, state: State, store: StoreDep) -> Teacher:
    rate_limit(state.public_limiter, f"login:{client_ip(request)}")
    row = await store.teacher_by_email(body.email)
    if not row or not verify_password(body.password, row.password_hash):
        raise ApiError(401, "Email or password is incorrect.")
    token = await store.create_token("teacher", row.id, TEACHER_TTL_HOURS)
    response.set_cookie(TEACHER_COOKIE, token, **cookie_options(state.settings, TEACHER_TTL_HOURS))
    return teacher_model(row)


@router.post("/logout")
async def logout(request: Request, response: Response, store: StoreDep) -> Ok:
    token = request.cookies.get(TEACHER_COOKIE)
    if token:
        await store.delete_token(token)
    response.delete_cookie(TEACHER_COOKIE, path="/")
    return Ok()


@router.get("/me")
async def me(teacher: TeacherDep) -> Teacher:
    return teacher_model(teacher)
