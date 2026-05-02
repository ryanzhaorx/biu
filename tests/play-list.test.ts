import { describe, expect, test, beforeEach, vi } from "vitest";

import { PlayMode } from "@/common/constants/audio";
import { usePlayList } from "@/store/play-list";

vi.mock("@/common/utils/audio", () => ({
  getAudioUrl: vi.fn(async () => ({ audioUrl: "https://audio.test/a.mp3", isLossless: false })),
  getDashUrl: vi.fn(async () => ({
    audioUrl: "https://video.test/a.mp3",
    videoUrl: "https://video.test/v.mp4",
    isLossless: false,
  })),
  getMVUrl: vi.fn(async () => ({
    audioUrl: "https://video.test/a.mp3",
    videoUrl: "https://video.test/v.mp4",
    isLossless: false,
  })),
  isUrlValid: vi.fn(url => typeof url === "string" && url.length > 0),
}));

vi.mock("@/service/audio-song-info", () => ({
  getAudioSongInfo: vi.fn(async ({ sid }) => ({
    data: {
      id: sid,
      uid: 1,
      uname: "owner",
      author: "owner",
      title: "audio-title",
      cover: "https://cover.test/c.png",
      intro: "",
      crtype: 1,
      duration: 123,
      passtime: Date.now(),
      curtime: Date.now(),
      aid: 0,
    },
  })),
}));

vi.mock("@/service/web-interface-view", () => ({
  getWebInterfaceView: vi.fn(async () => ({
    data: {
      aid: 100,
      title: "mv-title",
      pic: "https://cover.test/m.png",
      owner: { name: "owner", mid: 1 },
      pages: [
        { cid: 11, page: 1, part: "p1", duration: 60, first_frame: "https://ff.test/1.png" },
        { cid: 12, page: 2, part: "p2", duration: 60, first_frame: "https://ff.test/2.png" },
      ],
    },
  })),
}));

vi.mock("@heroui/react", async () => {
  const actual: any = await vi.importActual("@heroui/react");
  return { ...actual, addToast: vi.fn() };
});

beforeEach(() => {
  vi.clearAllMocks();
  usePlayList.getState().clear();
});

describe("play-list store", () => {
  test("initial state", () => {
    const s = usePlayList.getState();
    expect(s.isPlaying).toBe(false);
    expect(s.isMuted).toBe(false);
    expect(s.volume).toBe(0.5);
    expect(s.playMode).toBe(PlayMode.Loop);
    expect(s.rate).toBe(1);
    expect(s.list.length).toBe(0);
  });

  test("init sets audio props and handlers", async () => {
    const s = usePlayList.getState();
    await s.init();
    const audio = s.getAudio();
    expect(audio.volume).toBe(0.5);
    expect(audio.muted).toBe(false);
    expect(audio.playbackRate).toBe(1);
    expect(typeof audio.onplay).toBe("function");
  });

  test("setVolume, setRate, setPlayMode", async () => {
    const s = usePlayList.getState();
    await s.init();
    s.setVolume(0.8);
    s.setRate(1.25);
    s.togglePlayMode();
    s.togglePlayMode();
    const audio = s.getAudio();
    expect(usePlayList.getState().volume).toBe(0.8);
    expect(audio.volume).toBe(0.8);
    expect(usePlayList.getState().rate).toBe(1.25);
    expect(audio.playbackRate).toBe(1.25);
    expect(usePlayList.getState().playMode).toBe(PlayMode.Single);
    expect(audio.loop).toBe(true);
  });

  test("play audio adds item and toggles playing", async () => {
    const s = usePlayList.getState();
    await s.init();
    await s.play({ type: "audio", sid: 101, title: "a", cover: "", ownerName: "", ownerMid: 0 });
    expect(usePlayList.getState().list.length).toBe(1);
    const id = usePlayList.getState().playId as string;
    expect(typeof id).toBe("string");
    const audio = s.getAudio();
    expect(audio.src).toContain("audio.test");
    expect(navigator.mediaSession.playbackState).toBe("playing");
  });

  test("playList sets list and next/prev in sequence", async () => {
    const s = usePlayList.getState();
    await s.init();
    await s.playList([
      { type: "audio", sid: 1, title: "a1" },
      { type: "audio", sid: 2, title: "a2" },
    ]);
    const firstId = usePlayList.getState().playId as string;
    await s.next();
    const secondId = usePlayList.getState().playId as string;
    expect(secondId).not.toBe(firstId);
    await s.prev();
    expect(usePlayList.getState().playId).toBe(firstId);
  });

  test("random mode keeps pages order", async () => {
    const s = usePlayList.getState();
    await s.init();
    await s.playList([{ type: "mv", bvid: "BVx", title: "m1" }]);
    const mv = usePlayList.getState().list[0];
    const { getWebInterfaceView } = await import("@/service/web-interface-view");
    const pages = await getWebInterfaceView({ bvid: mv.bvid as string });
    usePlayList.setState(() => ({
      list: pages.data.pages.map(p => ({
        id: `${p.page}-id`,
        type: "mv",
        bvid: mv.bvid,
        aid: "100",
        cid: String(p.cid),
        title: "mv-title",
        cover: "",
        ownerName: "owner",
        ownerMid: 1,
        hasMultiPart: true,
        pageIndex: p.page,
        pageTitle: p.part,
        pageCover: p.first_frame,
        totalPage: pages.data.pages.length,
        duration: p.duration,
      })),
      playId: "1-id",
    }));
    s.togglePlayMode();
    s.setShouldKeepPagesOrderInRandomPlayMode(true);
    await s.next();
    expect(usePlayList.getState().playId).toBe("2-id");
  });

  test("addToNext inserts after current", async () => {
    const s = usePlayList.getState();
    await s.init();
    await s.playList([{ type: "audio", sid: 10, title: "a10" }]);
    const currentId = usePlayList.getState().playId as string;
    await s.addToNext({ type: "audio", sid: 20, title: "a20" });
    const idx = usePlayList.getState().list.findIndex(i => i.id === currentId);
    const nextItem = usePlayList.getState().list[idx + 1];
    expect(usePlayList.getState().nextId).toBe(nextItem.id);
    expect(nextItem.sid).toBe(20);
  });

  test("addList deduplicates and preserves playing item", async () => {
    const s = usePlayList.getState();
    await s.init();
    await s.playList([{ type: "audio", sid: 1, title: "a1" }]);
    await s.addList([
      { type: "audio", sid: 1, title: "a1" },
      { type: "audio", sid: 3, title: "a3" },
    ]);
    expect(usePlayList.getState().list.some(i => i.sid === 1)).toBe(true);
    expect(usePlayList.getState().list.some(i => i.sid === 3)).toBe(true);
    const newId = usePlayList.getState().playId as string;
    const newItem = usePlayList.getState().list.find(i => i.id === newId);
    expect(newItem?.sid).toBe(1);
  });

  test("del removes by id and clear works", async () => {
    const s = usePlayList.getState();
    await s.init();
    await s.playList([
      { type: "audio", sid: 1, title: "a1" },
      { type: "audio", sid: 2, title: "a2" },
    ]);
    const otherId = usePlayList.getState().list.find(i => i.sid === 2)?.id as string;
    await s.del(otherId);
    expect(usePlayList.getState().list.some(i => i.id === otherId)).toBe(false);
    s.clear();
    expect(usePlayList.getState().list.length).toBe(0);
    expect(usePlayList.getState().playId).toBeUndefined();
  });

  test("play handles data fetch failure gracefully", async () => {
    const s = usePlayList.getState();
    await s.init();
    // Mock getWebInterfaceView to return empty/error structure
    const { getWebInterfaceView } = await import("@/service/web-interface-view");
    vi.mocked(getWebInterfaceView).mockResolvedValueOnce({ code: -1 } as any);

    // This should not crash
    await s.play({ type: "mv", bvid: "BV_fail", title: "fail" });
    expect(usePlayList.getState().list.length).toBe(0);
  });

  test("addToNext handles data fetch failure gracefully", async () => {
    const s = usePlayList.getState();
    await s.init();
    await s.playList([{ type: "audio", sid: 1, title: "a1" }]);

    const { getWebInterfaceView } = await import("@/service/web-interface-view");
    vi.mocked(getWebInterfaceView).mockResolvedValueOnce({ code: -1 } as any);

    await s.addToNext({ type: "mv", bvid: "BV_fail", title: "fail" });
    expect(usePlayList.getState().list.length).toBe(1);
  });

  describe("RandomSequence mode", () => {
    test("shuffleOnceOnModeSwitch", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
        { type: "audio", sid: 3, title: "a3" },
      ]);
      const currentId = usePlayList.getState().playId;
      const listLength = usePlayList.getState().list.length;

      // Toggle to RandomSequence (3 clicks from Loop)
      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();

      expect(usePlayList.getState().playMode).toBe(PlayMode.RandomSequence);
      expect(usePlayList.getState().shuffledList).toBeDefined();
      expect(usePlayList.getState().shuffledList!.length).toBe(listLength);
      expect(usePlayList.getState().playId).toBe(currentId);
    });

    test("shuffleDifferentOnReenter", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
        { type: "audio", sid: 3, title: "a3" },
      ]);

      // Enter RandomSequence
      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();
      const firstShuffle = [...(usePlayList.getState().shuffledList || [])];

      // Exit to Loop
      s.togglePlayMode();

      // Re-enter RandomSequence
      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();
      const secondShuffle = usePlayList.getState().shuffledList;

      // Shuffle should be different (statistically very unlikely to be identical)
      const isDifferent = firstShuffle.some((id, idx) => id !== secondShuffle![idx]);
      expect(isDifferent || firstShuffle.join(",") !== secondShuffle!.join(",")).toBe(true);
    });

    test("nextPlaysShuffledOrder", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
        { type: "audio", sid: 3, title: "a3" },
      ]);
      const firstId = usePlayList.getState().playId as string;

      // Enter RandomSequence
      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();

      await s.next();
      const secondId = usePlayList.getState().playId as string;
      expect(secondId).not.toBe(firstId);

      await s.next();
      const thirdId = usePlayList.getState().playId as string;
      expect(thirdId).not.toBe(firstId);
      expect(thirdId).not.toBe(secondId);
    });

    test("prevPlaysShuffledOrder", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
        { type: "audio", sid: 3, title: "a3" },
      ]);
      const firstId = usePlayList.getState().playId as string;

      // Enter RandomSequence
      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();

      // Navigate to last
      await s.next();
      await s.next();
      await s.next();
      const lastId = usePlayList.getState().playId as string;

      // Prev should go to second-to-last
      await s.prev();
      const secondToLastId = usePlayList.getState().playId as string;
      expect(secondToLastId).not.toBe(lastId);
    });

    test("currentSongNotSkipped", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
        { type: "audio", sid: 3, title: "a3" },
      ]);
      const currentId = usePlayList.getState().playId;

      // Toggle through to RandomSequence
      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();

      expect(usePlayList.getState().playId).toBe(currentId);
    });

    test("existingPlayModesUnaffected", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
      ]);
      const firstId = usePlayList.getState().playId as string;

      // Test Loop mode
      expect(usePlayList.getState().playMode).toBe(PlayMode.Loop);
      await s.next();
      const secondId = usePlayList.getState().playId as string;
      expect(secondId).not.toBe(firstId);

      // Test Sequence mode
      s.togglePlayMode();
      expect(usePlayList.getState().playMode).toBe(PlayMode.Sequence);
      await s.next();
      expect(usePlayList.getState().playId).toBe(firstId);

      // Test Random mode
      s.togglePlayMode();
      s.togglePlayMode();
      expect(usePlayList.getState().playMode).toBe(PlayMode.Random);
      await s.next();
      const randomId = usePlayList.getState().playId as string;
      expect(randomId).not.toBe(firstId);
    });

    test("addSongMaintainsShuffledOrder", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
      ]);
      const shuffledBefore = [...(usePlayList.getState().shuffledList || [])];

      // Enter RandomSequence
      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();

      // Add new song
      await s.addList([{ type: "audio", sid: 3, title: "a3" }]);

      // Shuffled order for original items should be maintained
      const shuffledAfter = usePlayList.getState().shuffledList || [];
      const originalOrderMaintained = shuffledBefore.every((id, idx) => shuffledAfter[idx] === id);
      expect(originalOrderMaintained).toBe(true);
    });

    test("deleteSongMaintainsShuffledOrder", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
        { type: "audio", sid: 3, title: "a3" },
      ]);

      // Enter RandomSequence
      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();

      const shuffledBefore = [...(usePlayList.getState().shuffledList || [])];
      const currentPlayId = usePlayList.getState().playId as string;
      const idToDelete = shuffledBefore.find(id => id !== currentPlayId);

      // Delete non-playing song
      if (idToDelete) {
        await s.del(idToDelete);

        // Shuffled list should be updated but maintain order for remaining items
        const shuffledAfter = usePlayList.getState().shuffledList || [];
        expect(shuffledAfter.length).toBe(shuffledBefore.length - 1);
        expect(shuffledAfter).not.toContain(idToDelete);
      }
    });
  });

  describe("edge cases for RandomSequence", () => {
    test("emptyListSwitchMode", async () => {
      const s = usePlayList.getState();
      await s.init();

      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();

      expect(usePlayList.getState().playMode).toBe(PlayMode.RandomSequence);
      expect(usePlayList.getState().shuffledList).toBeUndefined();
    });

    test("singleSongListSwitchMode", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([{ type: "audio", sid: 1, title: "a1" }]);

      s.togglePlayMode();
      s.togglePlayMode();
      s.togglePlayMode();

      expect(usePlayList.getState().playMode).toBe(PlayMode.RandomSequence);
      expect(usePlayList.getState().shuffledList).toBeDefined();
      expect(usePlayList.getState().shuffledList!.length).toBe(1);
    });

    test("rapidModeSwitching", async () => {
      const s = usePlayList.getState();
      await s.init();
      await s.playList([
        { type: "audio", sid: 1, title: "a1" },
        { type: "audio", sid: 2, title: "a2" },
      ]);

      // Rapidly toggle modes
      for (let i = 0; i < 20; i++) {
        s.togglePlayMode();
      }

      // Should end up in a valid state
      const state = usePlayList.getState();
      expect(state.list.length).toBe(2);
      expect(state.playId).toBeDefined();
    });
  });
});
