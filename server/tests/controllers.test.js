import { jest } from "@jest/globals";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "test-secret";

// ES modules need unstable_mockModule, and the mocked modules must be imported afterwards.
const User = Object.assign(jest.fn(), { findOne: jest.fn(), findById: jest.fn() });
const Post = Object.assign(jest.fn(), { findById: jest.fn(), findByIdAndUpdate: jest.fn(), find: jest.fn() });
jest.unstable_mockModule("../models/User.js", () => ({ default: User }));
jest.unstable_mockModule("../models/Post.js", () => ({ default: Post }));

const { login, register } = await import("../controllers/auth.js");
const { addRemoveFriend, getUserFriends } = await import("../controllers/users.js");
const { likePost, getUserPosts, createPost } = await import("../controllers/posts.js");

const makeRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

beforeEach(() => jest.resetAllMocks());

describe("login", () => {
  test("400 when the user does not exist", async () => {
    User.findOne.mockReturnValue({ select: async () => null });
    const res = makeRes();
    await login({ body: { email: "a@b.com", password: "x" } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ msg: "Invalid credentials. " });
  });

  test("400 for a wrong password", async () => {
    {
      const doc = { _id: "u1", email: "a@b.com", password: await bcrypt.hash("right", 4) };
      doc.toObject = () => ({ _id: doc._id, email: doc.email, password: doc.password });
      User.findOne.mockReturnValue({ select: async () => doc });
    }
    const res = makeRes();
    await login({ body: { email: "a@b.com", password: "wrong" } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ msg: "Invalid credentials. " });
  });

  test("returns a signed token for the right password", async () => {
    {
      const doc = { _id: "u1", email: "a@b.com", password: await bcrypt.hash("right", 4) };
      doc.toObject = () => ({ _id: doc._id, email: doc.email, password: doc.password });
      User.findOne.mockReturnValue({ select: async () => doc });
    }
    const res = makeRes();
    await login({ body: { email: "a@b.com", password: "right" } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    const { token } = res.json.mock.calls[0][0];
    const payload = jwt.verify(token, "test-secret");
    expect(payload.id).toBe("u1");
    expect(payload.exp).toBeGreaterThan(payload.iat);
  });

  test("never sends the password hash back", async () => {
    const doc = { _id: "u1", password: await bcrypt.hash("right", 4) };
    doc.toObject = () => ({ _id: "u1", password: doc.password });
    User.findOne.mockReturnValue({ select: async () => doc });
    const res = makeRes();
    await login({ body: { email: "a@b.com", password: "right" } }, res);
    expect(res.json.mock.calls[0][0].user).toEqual({ _id: "u1" });
  });
});

describe("register", () => {
  test("stores a bcrypt hash, never the plain password", async () => {
    let created;
    User.mockImplementation((data) => {
      created = data;
      return { ...data, save: jest.fn().mockResolvedValue(data) };
    });
    const res = makeRes();
    await register({ body: { firstName: "A", lastName: "B", email: "a@b.com", password: "plain-pw" } }, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(created.password).not.toBe("plain-pw");
    expect(await bcrypt.compare("plain-pw", created.password)).toBe(true);
  });

  test("does not return the hash, and takes the picture from the uploaded file", async () => {
    let created;
    User.mockImplementation((data) => {
      created = data;
      return { save: jest.fn().mockResolvedValue({ ...data }) };
    });
    const res = makeRes();
    await register(
      { body: { firstName: "A", lastName: "B", email: "a@b.com", password: "plain-pw", picturePath: "../evil.png", friends: ["x"] }, file: { filename: "abc.png" } },
      res
    );
    expect(created.picturePath).toBe("abc.png");
    expect(created.friends).toEqual([]);
    expect(res.json.mock.calls[0][0].password).toBeUndefined();
  });

  test("400 for a missing or short password", async () => {
    const res = makeRes();
    await register({ body: { firstName: "A", lastName: "B", email: "a@b.com", password: "123" } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe("friends", () => {
  const person = (id, friends = []) => ({ _id: id, firstName: id, lastName: "x", friends, save: jest.fn() });

  test("addRemoveFriend adds a friend on both sides when not yet friends", async () => {
    const me = person("me");
    const other = person("other");
    User.findById.mockImplementation(async (id) => ({ me, other }[id]));
    const res = makeRes();
    await addRemoveFriend({ user: { id: "me" }, params: { id: "me", friendId: "other" } }, res);
    expect(me.friends).toEqual(["other"]);
    expect(other.friends).toEqual(["me"]);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test("addRemoveFriend removes the friend from the caller's list when already friends", async () => {
    const me = person("me", ["other"]);
    const other = person("other", ["me"]);
    User.findById.mockImplementation(async (id) => ({ me, other }[id]));
    await addRemoveFriend({ user: { id: "me" }, params: { id: "me", friendId: "other" } }, makeRes());
    expect(me.friends).toEqual([]);
    expect(other.friends).toEqual([]);
  });

  test("addRemoveFriend only removes the caller from the friend's list, not other friends", async () => {
    const me = person("me", ["other"]);
    const other = person("other", ["me", "third"]);
    User.findById.mockImplementation(async (id) => ({ me, other }[id]));
    await addRemoveFriend({ user: { id: "me" }, params: { id: "me", friendId: "other" } }, makeRes());
    expect(other.friends).toEqual(["third"]);
  });

  test("addRemoveFriend refuses to change another user's friends", async () => {
    const res = makeRes();
    await addRemoveFriend({ user: { id: "mallory" }, params: { id: "me", friendId: "other" } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(User.findById).not.toHaveBeenCalled();
  });

  test("getUserFriends returns only the public fields", async () => {
    const friend = { _id: "f1", firstName: "F", lastName: "L", occupation: "dev", location: "Cairo", picturePath: "p.jpg", password: "secret" };
    User.findById.mockImplementation(async (id) => (id === "me" ? { friends: ["f1"] } : friend));
    const res = makeRes();
    await getUserFriends({ params: { id: "me" } }, res);
    expect(res.json).toHaveBeenCalledWith([
      { _id: "f1", firstName: "F", lastName: "L", occupation: "dev", location: "Cairo", picturePath: "p.jpg" },
    ]);
  });
});

describe("posts", () => {
  test("createPost uses the logged-in user, not the id in the body", async () => {
    User.findById.mockResolvedValue({ firstName: "A", lastName: "B", location: "Cairo", picturePath: "me.png" });
    let saved;
    Post.mockImplementation((data) => {
      saved = data;
      return { save: jest.fn() };
    });
    Post.find.mockResolvedValue([]);
    const res = makeRes();
    await createPost(
      { user: { id: "u1" }, body: { userId: "victim", description: "hi", picturePath: "x.png" }, file: { filename: "r.png" } },
      res
    );
    expect(User.findById).toHaveBeenCalledWith("u1");
    expect(saved.userId).toBe("u1");
    expect(saved.picturePath).toBe("r.png");
    expect(res.status).toHaveBeenCalledWith(201);
  });

  test("likePost adds a like, then removes it", async () => {
    const likes = new Map();
    Post.findById.mockResolvedValue({ likes });
    Post.findByIdAndUpdate.mockImplementation(async (id, update) => ({ id, ...update }));

    await likePost({ user: { id: "u1" }, params: { id: "p1" }, body: { userId: "someone-else" } }, makeRes());
    expect(likes.get("u1")).toBe(true);

    await likePost({ user: { id: "u1" }, params: { id: "p1" }, body: { userId: "someone-else" } }, makeRes());
    expect(likes.has("u1")).toBe(false);
  });

  test("getUserPosts filters by userId", async () => {
    Post.find.mockResolvedValue([{ _id: "p1" }]);
    const res = makeRes();
    await getUserPosts({ params: { userId: "u1" } }, res);
    expect(Post.find).toHaveBeenCalledWith({ userId: "u1" });
    expect(res.json).toHaveBeenCalledWith([{ _id: "p1" }]);
  });
});
