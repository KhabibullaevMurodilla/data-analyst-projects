"""WeRateDogs tweet archive analysis."""
import numpy as np
import pandas as pd
from scipy import stats
from . import RAW


def load() -> pd.DataFrame:
    df = pd.read_csv(RAW / "dogs" / "twitter_archive_master.csv", parse_dates=["timestamp"])
    df["dog_stages"] = df.dog_stages.fillna("none").str.strip()
    df["breed_known"] = df.dog_breed.str.lower() != "cannot identified"
    df["ym"] = df.timestamp.dt.to_period("M").astype(str)
    return df


def rating_outliers(df, cap=5) -> pd.DataFrame:
    return df[df.rating > cap][["tweet_id", "name", "rating"]]


def favorite_retweet_fit(df) -> dict:
    r = stats.linregress(df.favorite_count, df.retweet_count)
    return {"slope": float(r.slope), "r2": float(r.rvalue ** 2), "pearson_r": float(r.rvalue)}


def monthly(df) -> pd.DataFrame:
    m = df.groupby("ym").agg(tweets=("tweet_id", "count"),
                             favorites=("favorite_count", "median"),
                             retweets=("retweet_count", "median")).reset_index()
    return m


def breeds(df, top=15) -> pd.DataFrame:
    k = df[df.breed_known]
    g = k.groupby("dog_breed").agg(n=("tweet_id", "count"), rating=("rating", "median"),
                                   favorites=("favorite_count", "median")).reset_index()
    return g.sort_values("n", ascending=False).head(top)


def stages(df) -> pd.DataFrame:
    g = df[df.rating <= 5].groupby("dog_stages").agg(n=("tweet_id", "count"),
                                                    rating=("rating", "mean"),
                                                    favorites=("favorite_count", "median")).reset_index()
    return g.sort_values("n", ascending=False)


def stage_rating_test(df) -> dict:
    d = df[df.rating <= 5]
    groups = [x.rating.values for k, x in d.groupby("dog_stages") if k != "none" and len(x) >= 20]
    h, p = stats.kruskal(*groups)
    return {"kruskal_h": float(h), "p": float(p)}


def sample_csv(path) -> None:
    """Small, text-free copy of the tweet archive for the browser Data explorer."""
    cols = ["tweet_id", "timestamp", "name", "dog_stages", "dog_breed", "source", "rating", "favorite_count", "retweet_count"]
    pd.read_csv(RAW / "dogs" / "twitter_archive_master.csv")[cols].to_csv(path, index=False)
